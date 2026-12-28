import { removeUndefined, sanitizeRelayUrl, unwrap } from "@snort/shared"
import debug from "debug"
import { EventEmitter } from "eventemitter3"
import type { RelayInfoDocument, SystemInterface } from "."
import { Connection, type RelaySettings } from "./connection"
import type { CountResponse, NostrEvent, OkResponse, ReqCommand, ReqFilter, TaggedNostrEvent } from "./nostr"

/**
 * Events which the ConnectionType must emit
 */
export interface ConnectionTypeEvents {
  change: () => void
  connected: (wasReconnect: boolean) => void
  error: () => void
  unverifiedEvent: (sub: string, e: TaggedNostrEvent) => void
  eose: (sub: string) => void
  closed: (sub: string, reason: string) => void
  disconnect: (code: number) => void
  auth: (challenge: string, relay: string, cb: (ev: NostrEvent) => void) => void
  notice: (msg: string) => void
  unknownMessage: (obj: Array<unknown>) => void
}

export type ConnectionSubscription = Record<string, never>

/**
 * Basic relay connection
 */
export type ConnectionType = {
  readonly id: string
  readonly address: string
  readonly info: RelayInfoDocument | undefined
  readonly isDown: boolean
  readonly isOpen: boolean
  readonly activeSubscriptions: number
  readonly maxSubscriptions: number
  /**
   * Settles when the relay's NIP-11 document load completes (optional; may be
   * absent on custom connection implementations).
   */
  readonly infoReady?: Promise<void>
  settings: RelaySettings
  ephemeral: boolean

  /**
   * Connect to relay
   */
  connect: () => Promise<void>

  /**
   * Disconnect relay
   */
  close: () => void

  /**
   * Publish an event to this relay
   */
  publish: (ev: NostrEvent, timeout?: number) => Promise<OkResponse>

  /**
   * Send request to relay
   */
  request: (req: ReqCommand, cbSent?: () => void) => void

  /**
   * Send raw json object on wire (used by negentropy sync)
   */
  sendRaw: (obj: object) => void

  /**
   * NIP-45 COUNT, resolves undefined if unsupported, closed or timed out
   */
  count?: (filters: Array<ReqFilter>, timeout?: number) => Promise<CountResponse | undefined>

  /**
   * Close a request
   */
  closeRequest: (id: string) => void
} & EventEmitter<ConnectionTypeEvents>

/**
 * Events which are emitted by the connection pool
 */
export interface ConnectionPoolEvents {
  connected: (address: string, wasReconnect: boolean) => void
  connectFailed: (address: string) => void
  event: (address: string, sub: string, e: TaggedNostrEvent) => void
  eose: (address: string, sub: string) => void
  disconnect: (address: string, code: number) => void
  auth: (address: string, challenge: string, relay: string, cb: (ev: NostrEvent) => void) => void
  notice: (address: string, msg: string) => void
}

/**
 * Base connection pool
 */
export type ConnectionPool = {
  getConnection(id: string): ConnectionType | undefined
  connect(address: string, options: RelaySettings, ephemeral: boolean): Promise<ConnectionType | undefined>
  disconnect(address: string): void
  broadcast(ev: NostrEvent, cb?: (rsp: OkResponse) => void): Promise<OkResponse[]>
  broadcastTo(address: string, ev: NostrEvent): Promise<OkResponse>
} & EventEmitter<ConnectionPoolEvents> &
  Iterable<[string, ConnectionType]>

/**
 * Function for building new connections
 */
export type ConnectionBuilder<T extends ConnectionType> = (
  address: string,
  options: RelaySettings,
  ephemeral: boolean,
) => Promise<T> | T

/**
 * Simple connection pool containing connections to multiple nostr relays
 */
export class DefaultConnectionPool<T extends ConnectionType = Connection>
  extends EventEmitter<ConnectionPoolEvents>
  implements ConnectionPool
{
  #system: SystemInterface
  #log = debug("ConnectionPool")

  /**
   * In-flight connection promises keyed by sanitized address. Concurrent
   * callers share the same promise instead of busy-polling or spawning
   * duplicate sockets.
   */
  #inflight = new Map<string, Promise<ConnectionType | undefined>>()

  /**
   * All currently connected websockets
   */
  #sockets = new Map<string, T>()

  /**
   * Builder function to create new sockets
   */
  #connectionBuilder: ConnectionBuilder<T>

  constructor(system: SystemInterface, builder?: ConnectionBuilder<T>) {
    super()
    this.#system = system
    if (builder) {
      this.#connectionBuilder = builder
    } else {
      // Connection satisfies ConnectionType; the cast is safe when no custom builder is supplied.
      this.#connectionBuilder = (addr, options, ephemeral) =>
        new Connection(addr, options, ephemeral) as ConnectionType as T
    }
  }

  /**
   * Get a connection object from the pool
   */
  getConnection(id: string) {
    // Fast path: already a sanitized address present in the pool.
    const direct = this.#sockets.get(id)
    if (direct) return direct
    const addr = sanitizeRelayUrl(id)
    if (addr) {
      return this.#sockets.get(addr)
    }
  }

  /**
   * Add a new relay to the pool
   */
  async connect(address: string, options: RelaySettings, ephemeral: boolean) {
    const addr = unwrap(sanitizeRelayUrl(address))

    // Share any in-flight connection attempt for this address.
    const pending = this.#inflight.get(addr)
    if (pending) {
      return pending
    }

    const p = this.#doConnect(addr, options, ephemeral)
    this.#inflight.set(addr, p)
    try {
      return await p
    } finally {
      this.#inflight.delete(addr)
    }
  }

  /**
   * Actual connection logic. `addr` must already be sanitized.
   */
  async #doConnect(addr: string, options: RelaySettings, ephemeral: boolean) {
    try {
      const existing = this.#sockets.get(addr)
      if (!existing) {
        const c = await this.#connectionBuilder(addr, options, ephemeral)
        this.#sockets.set(addr, c)

        // This is where we do check sigs.
        // Events from a relay tend to arrive in bursts (one WebSocket frame per
        // message, but many frames queued in the same microtask turn).  We
        // accumulate them with queueMicrotask so that a single batchVerify call
        // covers the whole burst, amortising the JS→WASM boundary overhead.
        let pendingBatch: Array<{ sub: string; ev: TaggedNostrEvent }> = []
        let batchScheduled = false

        const flushBatch = () => {
          batchScheduled = false
          const batch = pendingBatch
          pendingBatch = []

          if (!this.#system.checkSigs) {
            for (const { sub, ev } of batch) this.emit("event", addr, sub, ev)
            return
          }

          const results = this.#system.optimizer.batchVerify(batch.map(b => b.ev))
          for (let i = 0; i < batch.length; i++) {
            if (results[i]) {
              this.emit("event", addr, batch[i].sub, batch[i].ev)
            } else {
              this.#log("Reject invalid event %o", batch[i].ev)
            }
          }
        }

        c.on("unverifiedEvent", (s, e) => {
          pendingBatch.push({ sub: s, ev: e })
          if (!batchScheduled) {
            batchScheduled = true
            queueMicrotask(flushBatch)
          }
        })

        c.on("eose", s => this.emit("eose", addr, s))
        c.on("disconnect", code => this.emit("disconnect", addr, code))
        c.on("connected", r => this.emit("connected", addr, r))
        c.on("auth", (cx, r, cb) => this.emit("auth", addr, cx, r, cb))
        await c.connect()
        return c
      } else {
        // update settings if already connected
        existing.settings = options
        // upgrade to non-ephemeral, never downgrade
        if (existing.ephemeral && !ephemeral) {
          existing.ephemeral = ephemeral
        }
        // re-open if closed
        if (existing.ephemeral && !existing.isOpen) {
          await existing.connect()
        }
        return existing
      }
    } catch (e) {
      console.error(e)
      this.#log("%O", e)
      this.emit("connectFailed", addr)
      this.#sockets.delete(addr)
    }
  }

  /**
   * Remove relay from pool
   */
  disconnect(address: string) {
    const addr = unwrap(sanitizeRelayUrl(address))
    const c = this.#sockets.get(addr)
    if (c) {
      this.#sockets.delete(addr)
      c.close()
    }
  }

  /**
   * Broadcast event to all write relays.
   * @remarks Also write event to read relays of those who are `p` tagged in the event (Inbox model)
   */
  async broadcast(ev: NostrEvent, cb?: (rsp: OkResponse) => void) {
    const writeRelays = [...this.#sockets.values()].filter(a => !a.ephemeral && a.settings.write)
    const writes = writeRelays.map(async s => {
      try {
        const rsp = await s.publish(ev)
        cb?.(rsp)
        return rsp
      } catch (e) {
        console.error(e)
      }
      return
    })
    let replyRelays: Array<string> = []
    try {
      replyRelays = (await this.#system.requestRouter?.forReply(ev)) ?? []
    } catch (e) {
      console.error(e)
    }
    const oks = await Promise.all([
      ...writes,
      ...replyRelays.filter(a => !this.#sockets.has(unwrap(sanitizeRelayUrl(a)))).map(a => this.broadcastTo(a, ev)),
    ])
    return removeUndefined(oks)
  }

  /**
   * Send event to specific relay
   */
  async broadcastTo(address: string, ev: NostrEvent): Promise<OkResponse> {
    const addrClean = sanitizeRelayUrl(address)
    if (!addrClean) {
      throw new Error("Invalid relay address")
    }

    const existing = this.#sockets.get(addrClean)
    if (existing) {
      return await existing.publish(ev)
    } else {
      // Use internal connect method to avoid duplicate connections
      const c = await this.connect(address, { write: true, read: true }, true)
      if (!c) {
        throw new Error("Failed to connect to relay")
      }
      return await c.publish(ev)
    }
  }

  *[Symbol.iterator]() {
    for (const kv of this.#sockets) {
      yield kv
    }
  }
}
