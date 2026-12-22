import { unixNowMs } from "@snort/shared"
import debug from "debug"
import { EventEmitter } from "eventemitter3"
import WebSocket from "isomorphic-ws"
import type { ConnectionType, ConnectionTypeEvents } from "./connection-pool"
import { AuthTimeout, DefaultConnectTimeout } from "./const"
import { EventExt } from "./event-ext"
import EventKind from "./event-kind"
import { Nip11, type RelayInfoDocument } from "./impl/nip11"
import type { CountResponse, NostrEvent, OkResponse, ReqCommand, ReqFilter, TaggedNostrEvent } from "./nostr"

/**
 * Relay settings
 */
export interface RelaySettings {
  read: boolean
  write: boolean
}

export class Connection extends EventEmitter<ConnectionTypeEvents> implements ConnectionType {
  /** Upper bound on the pending-raw send queue (see #send) */
  static readonly MaxPendingRaw = 1000

  #log: debug.Debugger
  #ephemeralCheck?: ReturnType<typeof setInterval>
  #activity: number = unixNowMs()
  #expectAuth = false
  #authEpoch = 0
  #sentEvents = new Map<string, { event: NostrEvent; epoch: number; resent: boolean; parked: boolean }>()
  #ephemeral: boolean
  #closing = false
  #downCount = 0
  #activeRequests = new Map<string, ReqCommand>()
  #pendingCounts = new Map<string, { cmd: Array<unknown>; settle: (r: CountResponse | undefined) => void }>()
  #connectStarted = false
  #wasUp = false

  id: string
  readonly address: string
  Socket: WebSocket | null = null

  PendingRaw: Array<object> = []

  settings: RelaySettings
  info: RelayInfoDocument | undefined
  /**
   * Resolves once the NIP-11 document load has settled (success or failure).
   * Consumers that need relay capabilities (e.g. NIP-50 search) can await this
   * since the fetch runs in parallel with the WebSocket handshake.
   */
  #infoReady?: Promise<void>
  ConnectTimeout: number = DefaultConnectTimeout
  HasStateChange: boolean = true
  ReconnectTimer?: ReturnType<typeof setTimeout>
  EventsCallback: Map<string, (msg: Array<string | boolean>) => void>

  AwaitingAuth: Map<string, boolean>
  Authed = false

  constructor(addr: string, options: RelaySettings, ephemeral: boolean = false) {
    super()
    this.id = crypto.randomUUID()
    this.address = addr
    this.settings = options
    this.EventsCallback = new Map()
    this.AwaitingAuth = new Map()
    this.#ephemeral = ephemeral
    this.#log = debug("Connection").extend(addr)
  }

  get ephemeral() {
    return this.#ephemeral
  }

  set ephemeral(v: boolean) {
    this.#ephemeral = v
    this.#setupEphemeral()
  }

  get isOpen() {
    return this.Socket?.readyState === WebSocket.OPEN
  }

  /**
   * Promise that settles when the NIP-11 document load completes. Resolves
   * immediately if the doc is already loaded or was never started.
   */
  get infoReady(): Promise<void> {
    return this.#infoReady ?? Promise.resolve()
  }

  get isConnecting() {
    return this.Socket?.readyState === WebSocket.CONNECTING
  }

  get isDown() {
    return this.#downCount > 0
  }

  get ActiveRequests() {
    return [...this.#activeRequests.keys()]
  }

  async connect(awaitOpen = false) {
    // already connected
    if (this.isOpen || this.isConnecting) return
    // wait for re-connect timer
    if (this.ReconnectTimer) return
    // prevent race condition
    if (this.#connectStarted) return
    this.#connectStarted = true

    // Kick off the NIP-11 fetch in parallel with the WebSocket handshake
    // instead of blocking the connection on an HTTP round-trip (or its
    // timeout for relays that don't serve NIP-11). Features that need
    // `info` (auth, max_subscriptions, negentropy) fall back to defaults
    // until it resolves.
    if (this.info === undefined && this.#infoReady === undefined) {
      this.#infoReady = Nip11.loadRelayDocument(this.address)
        .then(doc => {
          this.info = doc
        })
        .catch(() => {
          // ignored
        })
    }

    try {
      const wasReconnect = this.Socket !== null
      if (this.Socket) {
        this.id = crypto.randomUUID()
        if (this.isOpen) {
          this.Socket.close()
        }
        this.Socket.onopen = null
        this.Socket.onmessage = null
        this.Socket.onerror = null
        this.Socket.onclose = null
        this.Socket = null
      }
      this.Socket = new WebSocket(this.address)
      this.Socket.onopen = () => this.#onOpen(wasReconnect)
      this.Socket.onmessage = e => this.#onMessage(e)
      this.Socket.onerror = e => this.#onError(e)
      this.Socket.onclose = e => this.#onClose(e)
      if (awaitOpen) {
        await new Promise((resolve, reject) => {
          this.once("connected", resolve)
          this.once("disconnect", reject)
        })
      }
    } catch (e) {
      this.#connectStarted = false
      throw e
    }
  }

  close() {
    this.#closing = true
    this.Socket?.close()
  }

  #onOpen(wasReconnect: boolean) {
    this.#downCount = 0
    this.#connectStarted = false
    this.#wasUp = true
    // Reset backoff so the next disconnect starts from DefaultConnectTimeout again
    this.ConnectTimeout = DefaultConnectTimeout
    this.#log(`Open!`)
    this.#setupEphemeral()
    this.emit("connected", wasReconnect)
    this.#sendPendingRaw()
  }

  #onClose(e: WebSocket.CloseEvent) {
    // Log close event details to console for debugging
    const closeMsg = `[${this.address}] WebSocket closed - Code: ${e.code}${e.reason ? `, Reason: ${e.reason}` : ""} (wasUp=${this.#wasUp}, connecting=${this.#connectStarted}, closing=${this.#closing})`
    if (e.code !== 1000 && e.code !== 1001) {
      // Abnormal closure codes
      console.warn(closeMsg)
    } else {
      this.#log(closeMsg)
    }

    // if not explicity closed or closed after, start re-connect timer
    if (this.#wasUp && !this.#closing) {
      this.#downCount++
      this.#reconnectTimer(e)
    } else {
      this.#downCount = 0
      if (this.ReconnectTimer) {
        clearTimeout(this.ReconnectTimer)
        this.ReconnectTimer = undefined
      }
    }

    this.emit("disconnect", e.code)
    this.#reset()
  }

  #reconnectTimer(e: WebSocket.CloseEvent) {
    if (this.ReconnectTimer) {
      clearTimeout(this.ReconnectTimer)
      this.ReconnectTimer = undefined
    }
    this.ConnectTimeout = this.ConnectTimeout * 2
    this.#log(
      `Closed (code=${e.code}), trying again in ${(this.ConnectTimeout / 1000).toFixed(0).toLocaleString()} sec`,
    )
    this.ReconnectTimer = setTimeout(() => {
      this.ReconnectTimer = undefined
      try {
        this.connect()
      } catch {}
    }, this.ConnectTimeout)
  }

  #onMessage(e: WebSocket.MessageEvent) {
    this.handleMessage(e.data as string)
  }

  /**
   * Handle one raw relay message. Split out from the socket handler so relay
   * protocol behaviour can be exercised without a websocket.
   * @internal
   */
  handleMessage(data: string) {
    this.#activity = unixNowMs()
    if (data.length > 0) {
      let msg: Array<string | NostrEvent | boolean>
      try {
        msg = JSON.parse(data) as Array<string | NostrEvent | boolean>
      } catch {
        this.#log("Dropping malformed relay message (JSON parse error): %s", data)
        return
      }
      const tag = msg[0] as string
      switch (tag) {
        case "AUTH": {
          if (this.#expectAuth || this.listenerCount("auth") > 0) {
            this.#onAuthAsync(msg[1] as string)
              .then(() => this.#sendPendingRaw())
              .catch(this.#log)
            // todo: stats events received
          } else {
            this.#log("Unexpected AUTH request — closing all subscriptions that don't require auth")
            // Relay requires auth for subscriptions that didn't expect it.
            // Close them locally so the query doesn't hang forever.
            for (const [id] of this.#activeRequests) {
              this.closeRequest(id)
            }
          }
          break
        }
        case "EVENT": {
          const ev = {
            ...(msg[2] as NostrEvent),
            relays: [this.address],
          } as TaggedNostrEvent

          if (!EventExt.isWellFormed(ev)) {
            this.#log("Rejecting malformed event %O", ev)
            return
          }
          this.emit("unverifiedEvent", msg[1] as string, ev)
          break
        }
        case "EOSE": {
          this.emit("eose", msg[1] as string)
          break
        }
        case "OK": {
          // feedback to broadcast call
          this.#log(`OK: %O`, msg)
          const id = msg[1] as string
          if (this.#retryRefusedEvent(id, msg)) {
            break
          }
          this.#sentEvents.delete(id)
          const cb = this.EventsCallback.get(id)
          if (cb) {
            this.EventsCallback.delete(id)
            cb(msg as Array<string | boolean>)
          }
          break
        }
        case "NOTICE": {
          this.emit("notice", msg[1] as string)
          this.#log(`NOTICE: ${msg[1]}`)
          break
        }
        case "COUNT": {
          const pending = this.#pendingCounts.get(msg[1] as string)
          const payload = msg[2] as unknown as CountResponse | undefined
          if (pending && payload && typeof payload.count === "number") {
            pending.settle(payload)
          }
          break
        }
        case "CLOSED": {
          const pendingCount = this.#pendingCounts.get(msg[1] as string)
          if (pendingCount && !String(msg[2] ?? "").startsWith("auth-required")) {
            pendingCount.settle(undefined)
          }
          // The relay has torn down this subscription — release its slot,
          // otherwise activeSubscriptions creeps up towards maxSubscriptions
          // and later REQs get parked instead of sent.
          const closedId = msg[1] as string
          if (this.#activeRequests.delete(closedId)) {
            this.emit("change")
          }
          this.emit("closed", closedId, msg[2] as string)
          this.#log(`CLOSED: ${msg.slice(1)}`)
          break
        }
        default: {
          this.emit("unknownMessage", msg)
          break
        }
      }
    }
  }

  #onError(e: WebSocket.ErrorEvent) {
    // WebSocket errors in browsers typically don't contain useful information
    // The close event will have more details (code and reason)
    if (e.error instanceof Error) {
      console.error(`[${this.address}] WebSocket error:`, e.error.message)
      this.#log("Error with details: %O", e.error)
    } else {
      console.warn(
        `[${this.address}] WebSocket error occurred (close event will contain more details). ReadyState: ${this.Socket?.readyState}`,
      )
      this.#log("Error event: %O", e)
    }
    this.emit("change")
    this.emit("error")
  }

  /**
   * Send event on this connection
   */
  sendEvent(e: NostrEvent) {
    if (!this.settings.write) {
      return
    }
    this.#sendTrackedEvent(e)
    // todo: stats events send
    this.emit("change")
  }

  #sendTrackedEvent(e: NostrEvent) {
    this.#sentEvents.set(e.id, { event: e, epoch: this.#authEpoch, resent: false, parked: false })
    this.#send(["EVENT", e])
  }

  #canAuthenticate() {
    return this.#expectAuth || this.listenerCount("auth") > 0 || this.AwaitingAuth.size > 0
  }

  #retryRefusedEvent(id: string, msg: Array<string | boolean | NostrEvent>) {
    const entry = this.#sentEvents.get(id)
    if (!entry || msg[2] !== false || !String(msg[3] ?? "").startsWith("auth-required")) {
      return false
    }
    if (entry.resent && entry.epoch === this.#authEpoch) {
      return false
    }
    if (entry.epoch < this.#authEpoch) {
      entry.epoch = this.#authEpoch
      entry.resent = true
      this.#log("Resending %s after auth-required refusal", id)
      this.#sendOnWire(["EVENT", entry.event])
      return true
    }
    if (!this.#canAuthenticate()) {
      return false
    }
    entry.parked = true
    return true
  }

  #resendParkedEvents() {
    for (const entry of this.#sentEvents.values()) {
      if (entry.parked) {
        entry.parked = false
        entry.resent = true
        entry.epoch = this.#authEpoch
        this.#log("Auth successful, resending refused event %s", entry.event.id)
        this.#sendOnWire(["EVENT", entry.event])
      }
    }
  }

  /**
   * Send event on this connection and wait for OK response
   */
  async publish(e: NostrEvent, timeout = 5000) {
    return await new Promise<OkResponse>((resolve, reject) => {
      if (!this.settings.write) {
        reject(new Error("Not a write relay"))
        return
      }

      if (this.EventsCallback.has(e.id)) {
        resolve({
          ok: false,
          id: e.id,
          relay: this.address,
          message: "Duplicate request",
          event: e,
        })
        return
      }
      const t = setTimeout(() => {
        this.EventsCallback.delete(e.id)
        this.#sentEvents.delete(e.id)
        resolve({
          ok: false,
          id: e.id,
          relay: this.address,
          message: "Timeout waiting for OK response",
          event: e,
        })
      }, timeout)

      this.EventsCallback.set(e.id, msg => {
        clearTimeout(t)
        const [_, id, accepted, message] = msg
        resolve({
          ok: accepted as boolean,
          id: id as string,
          relay: this.address,
          message: message as string | undefined,
          event: e,
        })
      })

      this.#sendTrackedEvent(e)
      // todo: stats events send
      this.emit("change")
    })
  }

  /**
   * Using relay document to determine if this relay supports a feature
   */
  supportsNip(n: number) {
    return this.info?.supported_nips?.some(a => a === n) ?? false
  }

  /**
   * Send command to the relay
   * @param cmd The REQ to send to the server
   * @param cbSent Callback when sent to relay
   */
  request(cmd: ReqCommand, cbSent?: () => void): void {
    const filters = cmd.slice(2) as Array<ReqFilter>
    const requestKinds = new Set(filters.flatMap(a => a.kinds ?? []))
    const ExpectAuth = [EventKind.DirectMessage, EventKind.GiftWrap, 7000 as EventKind]
    if (ExpectAuth.some(a => requestKinds.has(a)) && !this.#expectAuth) {
      this.#expectAuth = true
      this.#log("Setting expectAuth flag %o", requestKinds)
    }

    this.#sendRequestCommand(cmd)
    cbSent?.()
    this.emit("change")
  }

  /**
   * Send a NIP-45 COUNT and resolve with the relay's payload, or undefined on
   * CLOSED, timeout or disconnect
   */
  count(filters: Array<ReqFilter>, timeout = 5000): Promise<CountResponse | undefined> {
    return new Promise(resolve => {
      const id = crypto.randomUUID()
      const cmd = ["COUNT", id, ...filters]
      const t = setTimeout(() => settle(undefined), timeout)
      const settle = (r: CountResponse | undefined) => {
        clearTimeout(t)
        this.#pendingCounts.delete(id)
        resolve(r)
      }
      this.#pendingCounts.set(id, { cmd, settle })
      try {
        this.#send(cmd)
      } catch {
        settle(undefined)
      }
    })
  }

  closeRequest(id: string) {
    if (this.#activeRequests.has(id)) {
      this.#activeRequests.delete(id)
      this.#send(["CLOSE", id])
      this.emit("eose", id)
      this.emit("change")
    }
  }

  get activeSubscriptions() {
    return this.#activeRequests.size
  }

  get maxSubscriptions() {
    return this.info?.limitation?.max_subscriptions ?? 20
  }

  #sendRequestCommand(cmd: ReqCommand) {
    try {
      this.#activeRequests.set(cmd[1], cmd)
      this.#send(cmd)
    } catch (e) {
      console.error(e)
    }
  }

  #reset() {
    // reset connection Id on disconnect, for query-tracking
    this.id = crypto.randomUUID()
    this.#expectAuth = false
    this.#sentEvents.clear()
    this.#log("Reset active=%O, raw=%O", [...this.#activeRequests.keys()], [...this.PendingRaw])
    for (const [id] of this.#activeRequests) {
      this.emit("closed", id, "connection closed")
    }
    for (const raw of this.PendingRaw) {
      if (Array.isArray(raw) && raw[0] === "REQ") {
        this.emit("closed", raw[1], "connection closed")
      }
    }
    this.#activeRequests.clear()
    for (const [, p] of [...this.#pendingCounts]) {
      p.settle(undefined)
    }
    this.PendingRaw = []

    this.emit("change")
  }

  /**
   * Send raw json object on wire
   */
  sendRaw(obj: object) {
    this.#send(obj)
  }

  #send(obj: object) {
    const authPending = !this.Authed && (this.AwaitingAuth.size > 0 || this.info?.limitation?.auth_required === true)
    if (!this.isOpen || authPending) {
      this.PendingRaw.push(obj)
      // Bound the queue so a connection stuck awaiting auth (e.g. no signer)
      // doesn't accumulate messages without limit.
      if (this.PendingRaw.length > Connection.MaxPendingRaw) {
        this.PendingRaw.splice(0, this.PendingRaw.length - Connection.MaxPendingRaw)
      }
      return false
    }

    this.#sendPendingRaw()
    this.#sendOnWire(obj)
  }

  #sendPendingRaw() {
    while (this.PendingRaw.length > 0) {
      const next = this.PendingRaw.shift()
      if (next) {
        this.#sendOnWire(next)
      }
    }
  }

  #sendOnWire(obj: unknown) {
    if (this.Socket?.readyState !== WebSocket.OPEN) {
      throw new Error(`Socket is not open, state is ${this.Socket?.readyState}`)
    }
    const json = JSON.stringify(obj)
    this.#activity = unixNowMs()
    this.Socket.send(json)
    return true
  }

  async #onAuthAsync(challenge: string): Promise<void> {
    const authCleanup = () => {
      this.AwaitingAuth.delete(challenge)
    }
    this.AwaitingAuth.set(challenge, true)
    const authEvent = await new Promise<NostrEvent>((resolve, reject) => {
      const t = setTimeout(() => {
        authCleanup()
        reject(new Error("AUTH handler timed out — no auth event provided"))
      }, AuthTimeout)
      this.emit("auth", challenge, this.address, (ev: NostrEvent) => {
        clearTimeout(t)
        resolve(ev)
      })
    })
    this.#log("Auth result: %o", authEvent)
    if (!authEvent) {
      authCleanup()
      throw new Error("No auth event")
    }

    return await new Promise(resolve => {
      const t = setTimeout(() => {
        authCleanup()
        resolve()
      }, AuthTimeout)

      this.EventsCallback.set(authEvent.id, msg => {
        clearTimeout(t)
        authCleanup()
        if (!this.isOpen) {
          this.Authed = false
          this.#log("Auth abandoned, socket is not open")
        } else if (msg.length > 3 && msg[2] === true) {
          this.Authed = true
          this.#authEpoch++
          this.#resendParkedEvents()
          // Resend all active requests after successful auth
          this.#log("Auth successful, resending %d active requests", this.#activeRequests.size)
          for (const [, cmd] of this.#activeRequests) {
            this.#sendOnWire(cmd)
          }
          for (const [, p] of this.#pendingCounts) {
            this.#sendOnWire(p.cmd)
          }
        }
        resolve()
      })

      this.#sendOnWire(["AUTH", authEvent])
    })
  }

  #setupEphemeral() {
    if (this.#ephemeralCheck) {
      clearInterval(this.#ephemeralCheck)
      this.#ephemeralCheck = undefined
    }
    if (this.ephemeral) {
      this.#ephemeralCheck = setInterval(() => {
        const lastActivity = unixNowMs() - this.#activity
        if (lastActivity > 10_000 && !this.#closing) {
          if (this.#activeRequests.size > 0) {
            this.#log("Inactive connection has %d active requests! %O", this.#activeRequests.size, this.#activeRequests)
          } else {
            this.close()
          }
        }
      }, 5_000)
    }
  }
}
