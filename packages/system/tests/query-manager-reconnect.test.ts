/**
 * Tests for streaming (leaveOpen) subscriptions surviving a relay reconnect.
 *
 * The bug: `Connection.#reset()` clears its active REQ list on close and never
 * replays it, and `QueryManager`'s disconnect handler drops the matching
 * traces. Nothing ever re-sent them, so a long-lived query (live chat) went
 * permanently deaf on that relay after a single websocket blip — the query
 * object stays alive, so React never rebuilds it and events silently stop
 * arriving until the page is reloaded.
 */

import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import type { CachedTable } from "@snort/shared"
import { EventEmitter } from "eventemitter3"
import { SocialGraph } from "nostr-social-graph"
import type { RelayInfoDocument, SystemInterface } from "../src"
import type { CachedMetadata, UsersFollows } from "../src/cache"
import type { RelaySettings } from "../src/connection"
import type { ConnectionPool, ConnectionPoolEvents, ConnectionType, ConnectionTypeEvents } from "../src/connection-pool"
import type { NostrEvent, OkResponse, ReqCommand, ReqFilter, TaggedNostrEvent } from "../src/nostr"
import type { RelayMetadataLoader } from "../src/outbox"
import type { ProfileLoaderService } from "../src/profile-cache"
import { Connection } from "../src/connection"
import { QueryManager } from "../src/query-manager"
import { DefaultOptimizer } from "../src/query-optimizer"
import { RequestBuilder } from "../src/request-builder"
import { fallbackSyncSince, SyncIneligibleKinds } from "../src/query-sync"
import type { SystemConfig, SystemSnapshot } from "../src/system"

/** Mock connection which can be closed and re-opened like a real websocket */
class MockConnection extends EventEmitter<ConnectionTypeEvents> implements ConnectionType {
  id: string
  readonly address: string
  info: RelayInfoDocument | undefined = undefined
  settings: RelaySettings = { read: true, write: true }
  ephemeral = false

  #open: boolean
  #down = false

  sentRequests: Array<ReqCommand> = []
  activeRequests = new Set<string>()
  closedRequests: Array<string> = []

  constructor(address: string, open = true) {
    super()
    this.id = crypto.randomUUID()
    this.address = address
    this.#open = open
  }

  get isOpen() {
    return this.#open
  }
  get isDown() {
    return this.#down
  }
  get activeSubscriptions() {
    return this.activeRequests.size
  }
  get maxSubscriptions() {
    return this.info?.limitation?.max_subscriptions ?? 20
  }

  async connect() {}
  close() {}
  async publish(ev: NostrEvent): Promise<OkResponse> {
    return { ok: true, id: "", message: "", relay: this.address, event: ev }
  }

  request(req: ReqCommand, cbSent?: () => void) {
    if (!this.#open) return
    this.sentRequests.push(req)
    this.activeRequests.add(req[1])
    cbSent?.()
  }

  closeRequest(id: string) {
    if (this.activeRequests.delete(id)) {
      this.closedRequests.push(id)
      this.emit("eose", id)
    }
  }
  sendRaw(_obj: object) {}

  get maxSubscriptionsOverride() {
    return this.info?.limitation?.max_subscriptions
  }

  /** Relay sends CLOSED for a subscription (mirrors Connection's handling) */
  simulateRelayClosed(id: string, reason: string) {
    this.activeRequests.delete(id)
    this.emit("closed", id, reason)
  }

  /** Mirrors Connection.#onClose + #reset: drop active REQs, new connection id */
  simulateDisconnect() {
    this.#open = false
    for (const id of this.activeRequests) {
      this.emit("closed", id, "connection closed")
    }
    this.activeRequests.clear()
    this.id = crypto.randomUUID()
    this.emit("disconnect", 1006)
  }

  /** Mirrors Connection.connect + #onOpen: new connection id, "connected" */
  simulateReconnect() {
    this.id = crypto.randomUUID()
    this.#open = true
    this.emit("connected", true)
  }
}

class MockPool extends EventEmitter<ConnectionPoolEvents> implements ConnectionPool {
  #connections = new Map<string, MockConnection>()

  add(conn: MockConnection) {
    this.#connections.set(conn.address, conn)
    // Re-emit connection lifecycle on the pool, like ConnectionPool does
    conn.on("disconnect", code => this.emit("disconnect", conn.address, code))
    conn.on("connected", wasReconnect => this.emit("connected", conn.address, wasReconnect))
  }

  getConnection(id: string): ConnectionType | undefined {
    return this.#connections.get(id)
  }

  async connect(address: string, _options: RelaySettings, _ephemeral: boolean) {
    return this.#connections.get(address)
  }

  disconnect(_address: string) {}

  async broadcast(_ev: NostrEvent): Promise<OkResponse[]> {
    return []
  }
  async broadcastTo(address: string, ev: NostrEvent): Promise<OkResponse> {
    return { ok: true, id: "", message: "", relay: address, event: ev }
  }

  *[Symbol.iterator]() {
    for (const kv of this.#connections) {
      yield kv
    }
  }
}

function makeSystem(pool: MockPool): SystemInterface {
  const config: SystemConfig = {
    relays: { preload: async () => {} } as unknown as CachedTable<any>,
    profiles: {} as CachedTable<CachedMetadata>,
    contactLists: {} as CachedTable<UsersFollows>,
    optimizer: DefaultOptimizer,
    checkSigs: false,
    automaticOutboxModel: false,
    buildFollowGraph: false,
    fallbackSync: "since",
    socialGraphInstance: new SocialGraph("00".repeat(32)),
    disableSyncModule: true,
  }

  return {
    pool,
    config,
    cacheRelay: undefined,
    requestRouter: undefined,
    checkSigs: false,
    optimizer: DefaultOptimizer,
    relayLoader: { TrackKeys: () => {} } as unknown as RelayMetadataLoader,
    profileLoader: {} as ProfileLoaderService,
    userFollowsCache: {} as CachedTable<UsersFollows>,
    traceTimeline: undefined,
    async Init() {},
    GetQuery: () => undefined,
    Query: () => {
      throw new Error("not used")
    },
    Fetch: () => Promise.resolve([]),
    async ConnectToRelay() {},
    DisconnectRelay() {},
    HandleEvent() {},
    async BroadcastEvent() {
      return []
    },
    async WriteOnceToRelay() {
      return { ok: true, id: "", message: "", relay: "" }
    },
    takeSnapshot(): SystemSnapshot {
      return { queries: [] }
    },
    emit: () => false,
    on: () => ({}) as any,
    off: () => ({}) as any,
    once: () => ({}) as any,
    removeAllListeners: () => ({}) as any,
    listeners: () => [],
    listenerCount: () => 0,
    eventNames: () => [],
    addListener: () => ({}) as any,
    removeListener: () => ({}) as any,
  } as unknown as SystemInterface
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

function makeStreamingRb(id: string) {
  const rb = new RequestBuilder(id)
  rb.withOptions({ groupingDelay: 0, leaveOpen: true })
  rb.withFilter().kinds([1311]).tag("a", ["30311:aa:stream"]).limit(200)
  return rb
}

describe("QueryManager: fallback sync of backdated kinds", () => {
  const day = 24 * 60 * 60
  const me = "aa".repeat(32)
  const latest = Math.floor(Date.now() / 1000) - 60 * 60

  async function firstReq(fallbackSync: "since" | "range-sync", kind: number, cached: Array<number>) {
    const pool = new MockPool()
    const system = makeSystem(pool)
    system.config.fallbackSync = fallbackSync
    system.config.disableSyncModule = false
    const events = cached.map((created_at, i) => ({
      id: `${i}`.repeat(64),
      pubkey: me,
      kind,
      created_at,
      content: "",
      sig: "",
      tags: [["p", me]],
      relays: [],
    }))
    Object.assign(system, { cacheRelay: { query: async () => events } })
    const conn = new MockConnection("wss://relay.test")
    pool.add(conn)
    const qm = new QueryManager(system)
    const rb = new RequestBuilder("dms")
    rb.withOptions({ groupingDelay: 0, useSyncModule: true })
    rb.withFilter().kinds([kind]).tag("p", [me])
    qm.query(rb).start()
    await sleep(20)
    for (let i = 0; i < conn.sentRequests.length; i++) {
      conn.emit("eose", conn.sentRequests[i][1])
      await sleep(1)
    }
    qm.destroy()
    const sent = conn.sentRequests.map(r => r[2] as ReqFilter)
    return sent[sent.length - 1]
  }

  for (const kind of SyncIneligibleKinds) {
    test(`since fallback reaches back 2 days for kind ${kind}`, async () => {
      expect((await firstReq("since", kind, [latest - day, latest])).since).toBe(latest - 2 * day)
    })

    test(`since fallback asks for all of kind ${kind} with an empty cache`, async () => {
      expect((await firstReq("since", kind, [])).since).toBeUndefined()
    })

    test(`range-sync fallback reaches back 2 days for kind ${kind}`, async () => {
      expect((await firstReq("range-sync", kind, [latest])).since).toBeLessThanOrEqual(latest - 2 * day)
    })
  }

  test("since fallback ignores newer events of other kinds for gift wraps", () => {
    const ev = (kind: number, created_at: number) =>
      ({ id: "", pubkey: me, kind, created_at, content: "", sig: "", tags: [], relays: [] }) as TaggedNostrEvent
    const cached = [ev(1059, latest - day), ev(4, latest)]
    expect(fallbackSyncSince({ kinds: [1059] }, cached)).toBe(latest - 3 * day)
  })

  test("since fallback continues after the newest event of other kinds", async () => {
    expect((await firstReq("since", 1, [latest])).since).toBe(latest + 1)
  })
})

describe("QueryManager — streaming subscriptions across reconnects", () => {
  let pool: MockPool
  let system: SystemInterface
  let qm: QueryManager

  beforeEach(() => {
    pool = new MockPool()
    system = makeSystem(pool)
    qm = new QueryManager(system)
  })

  afterEach(() => {
    qm.destroy()
  })

  test("leaveOpen query is re-subscribed after the relay reconnects", async () => {
    const conn = new MockConnection("wss://relay.test")
    pool.add(conn)

    const q = qm.query(makeStreamingRb("stream:test"))
    q.start()
    await sleep(20)

    expect(conn.sentRequests.length).toBe(1)
    const firstSubId = conn.sentRequests[0][1]

    conn.simulateDisconnect()
    conn.simulateReconnect()
    await sleep(20)

    expect(conn.sentRequests.length).toBe(2)
    const second = conn.sentRequests[1]
    expect(second[0]).toBe("REQ")
    expect(second[1]).not.toBe(firstSubId)
    // Same filters as the original subscription
    expect(second[2]).toEqual({ kinds: [1311], "#a": ["30311:aa:stream"], limit: 200 })

    // Exactly one live trace for the relay — no stale duplicates
    expect(q.traces.filter(t => t.relay === conn.address).length).toBe(1)
  })

  test("events received after reconnect reach the feed", async () => {
    const conn = new MockConnection("wss://relay.test")
    pool.add(conn)

    const q = qm.query(makeStreamingRb("stream:test-events"))
    q.start()
    await sleep(20)

    conn.simulateDisconnect()
    conn.simulateReconnect()
    await sleep(20)

    const sub = conn.sentRequests[conn.sentRequests.length - 1][1]
    pool.emit("event", conn.address, sub, {
      id: "e1",
      kind: 1311,
      pubkey: "bb",
      created_at: 1000,
      content: "hello after reconnect",
      tags: [["a", "30311:aa:stream"]],
      sig: "",
      relays: [],
    })

    expect(q.feed.snapshot.map(a => a.id)).toContain("e1")
  })

  test("cancelled queries are not re-subscribed on reconnect", async () => {
    const conn = new MockConnection("wss://relay.test")
    pool.add(conn)

    const q = qm.query(makeStreamingRb("stream:test-cancelled"))
    q.start()
    await sleep(20)
    expect(conn.sentRequests.length).toBe(1)

    // cancel() sets cancelAt in the future; force it into the past
    q.cancel()
    await sleep(1100)

    conn.simulateDisconnect()
    conn.simulateReconnect()
    await sleep(20)

    expect(conn.sentRequests.length).toBe(1)
  })
})

describe("QueryManager — subscription slot accounting", () => {
  let pool: MockPool
  let system: SystemInterface
  let qm: QueryManager

  beforeEach(() => {
    pool = new MockPool()
    system = makeSystem(pool)
    qm = new QueryManager(system)
  })

  afterEach(() => {
    qm.destroy()
  })

  test("CLOSE is sent and the slot freed when a cancelled query is cleaned up", async () => {
    const conn = new MockConnection("wss://relay.test")
    pool.add(conn)

    const q = qm.query(makeStreamingRb("stream:slot-a"))
    q.start()
    await sleep(20)
    expect(conn.activeSubscriptions).toBe(1)
    const subId = conn.sentRequests[0][1]

    // Navigate away: subscriber unsubscribes, cleanup removes the query
    // (cancel() holds it for 1s, the cleanup timer ticks every 1s)
    q.cancel()
    await sleep(2200)

    expect(conn.closedRequests).toContain(subId)
    expect(conn.activeSubscriptions).toBe(0)
  })

  test("navigating between streams does not exhaust the relay subscription limit", async () => {
    const conn = new MockConnection("wss://relay.test")
    conn.info = { limitation: { max_subscriptions: 2 } } as RelayInfoDocument
    pool.add(conn)

    // Visit 2 streams in a row, cancelling each as we navigate away
    for (let i = 0; i < 2; i++) {
      const q = qm.query(makeStreamingRb(`stream:nav-${i}`))
      q.start()
      await sleep(20)
      q.cancel()
      await sleep(2200) // let #cleanup remove it
    }

    // The next stream's chat must still get a REQ on the wire
    const q = qm.query(makeStreamingRb("stream:nav-last"))
    q.start()
    await sleep(20)

    expect(conn.activeSubscriptions).toBe(1)
    expect(conn.sentRequests[conn.sentRequests.length - 1][1]).toBe(q.traces[0].id)
  })

  test("relay-initiated CLOSED frees the subscription slot (real Connection)", () => {
    const conn = new Connection("wss://relay.test", { read: true, write: false })

    conn.request(["REQ", "sub-1", { kinds: [1311], limit: 10 }])
    conn.request(["REQ", "sub-2", { kinds: [1311], limit: 10 }])
    expect(conn.activeSubscriptions).toBe(2)

    // Relay drops one subscription (rate limit, auth, policy, ...)
    conn.handleMessage(JSON.stringify(["CLOSED", "sub-1", "rate-limited"]))

    // The slot must be released, otherwise activeSubscriptions creeps up to
    // maxSubscriptions and later REQs are parked instead of sent.
    expect(conn.activeSubscriptions).toBe(1)
    expect(conn.ActiveRequests).toEqual(["sub-2"])
  })
})
