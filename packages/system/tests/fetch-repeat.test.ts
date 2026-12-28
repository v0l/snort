import { afterEach, describe, expect, test } from "bun:test"
import type { NostrEvent } from "../src/nostr"
import { NostrSystem } from "../src/nostr-system"
import { RequestBuilder } from "../src/request-builder"

const author = "aa".repeat(32)

function makeEvent(id: string): NostrEvent {
  return { id: id.repeat(32), kind: 1, pubkey: author, created_at: 100, tags: [], content: "", sig: "" }
}

describe("repeat fetch with the same request id", () => {
  const servers: Array<ReturnType<typeof Bun.serve>> = []
  const systems: Array<NostrSystem> = []

  async function setup(answerReq = true) {
    const published: Array<string> = []
    const reqs: Array<Array<any>> = []
    const server = Bun.serve({
      port: 0,
      fetch(req, srv) {
        if (srv.upgrade(req)) return
        return new Response("not found", { status: 404 })
      },
      websocket: {
        message(ws, data) {
          const msg = JSON.parse(String(data))
          if (msg[0] === "REQ") {
            reqs.push(msg)
            if (answerReq) ws.send(JSON.stringify(["EOSE", msg[1]]))
          } else if (msg[0] === "EVENT") {
            published.push(msg[1].id)
            ws.send(JSON.stringify(["OK", msg[1].id, true, ""]))
          }
        },
      },
    })
    servers.push(server)
    const system = new NostrSystem({ checkSigs: false })
    systems.push(system)
    system.pool.broadcastTo = async (relay, event) => ({ ok: true, id: event.id, relay, event })
    await system.ConnectToRelay(`ws://localhost:${server.port}`, { read: true, write: true })
    system.pool.connect = async () => undefined
    return { system, published, reqs }
  }

  test("FetchAll resolves for a query answered from cache", async () => {
    const cached = { ...makeEvent("04"), relays: [] }
    const system = new NostrSystem({
      checkSigs: false,
      cachingRelay: { query: async () => [cached], event: async () => true } as any,
    })
    systems.push(system)
    const rb = new RequestBuilder("cached")
    rb.withFilter().ids([cached.id])

    await system.Fetch(rb)
    await system.FetchAll()
  })

  test("Fetch leaves a query that has a subscriber", async () => {
    const { system } = await setup()
    const request = () => {
      const rb = new RequestBuilder("shared")
      rb.withFilter().kinds([1]).limit(1)
      return rb
    }

    const fetched = system.Fetch(request())
    system.Query(request())
    await fetched
    await Bun.sleep(2500)

    expect(system.GetQuery("shared")).toBeDefined()
  })

  afterEach(() => {
    for (const s of systems.splice(0)) {
      for (const [address] of s.pool) s.DisconnectRelay(address)
    }
    for (const s of servers.splice(0)) s.stop(true)
  })

  test("a second BroadcastEvent sends the event", async () => {
    const { system, published } = await setup()
    const first = makeEvent("01")
    const second = makeEvent("02")

    await system.BroadcastEvent(first)
    await system.BroadcastEvent(second)

    expect(published).toEqual([first.id, second.id])
  })

  test("BroadcastEvent sends while the relay list lookup is unanswered", async () => {
    const { system, published } = await setup(false)
    const ev = makeEvent("03")

    system.BroadcastEvent(ev)
    await Bun.sleep(500)

    expect(published).toEqual([ev.id])
  })

  test("a repeated Fetch resolves and asks again once the query is gone", async () => {
    const { system, reqs } = await setup()
    const request = () => {
      const rb = new RequestBuilder("repeat")
      rb.withFilter().kinds([1]).limit(1)
      return rb
    }

    await system.Fetch(request())
    await system.Fetch(request())
    await Bun.sleep(2500)
    expect(system.GetQuery("repeat")).toBeUndefined()
    await system.Fetch(request())

    expect(reqs.filter(r => r[2].kinds.includes(1))).toHaveLength(2)
  })
})
