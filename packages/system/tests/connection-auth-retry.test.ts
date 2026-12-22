import { afterEach, describe, expect, test } from "bun:test"
import { Connection } from "../src/connection"
import type { NostrEvent } from "../src/nostr"

type Mode = "challenge-on-open" | "challenge-on-refusal" | "always-refuse"

function makeEvent(n: number): NostrEvent {
  return {
    id: n.toString(16).padStart(64, "0"),
    pubkey: "b".repeat(64),
    created_at: Math.floor(Date.now() / 1000),
    kind: 1,
    tags: [],
    content: `note ${n}`,
    sig: "c".repeat(128),
  } as NostrEvent
}

describe("Connection resends events refused with auth-required", () => {
  let server: ReturnType<typeof Bun.serve> | undefined
  let conn: Connection | undefined
  let received: Array<Array<any>> = []
  let sockets: Array<any> = []

  afterEach(() => {
    conn?.close()
    server?.stop(true)
    received = []
    sockets = []
  })

  function startRelay(mode: Mode) {
    let authed = false
    let challengeCount = 0
    const challenge = (ws: any) => {
      challengeCount++
      ws.send(JSON.stringify(["AUTH", `challenge-${challengeCount}`]))
    }
    server = Bun.serve({
      port: 0,
      fetch(req, srv) {
        if (srv.upgrade(req)) return
        return new Response("not found", { status: 404 })
      },
      websocket: {
        open(ws) {
          sockets.push(ws)
          if (mode === "challenge-on-open") challenge(ws)
        },
        message(ws, data) {
          const msg = JSON.parse(String(data))
          received.push(msg)
          if (msg[0] === "AUTH") {
            authed = mode !== "always-refuse"
            ws.send(JSON.stringify(["OK", msg[1].id, true, ""]))
          } else if (msg[0] === "EVENT") {
            if (authed) {
              ws.send(JSON.stringify(["OK", msg[1].id, true, ""]))
            } else {
              ws.send(JSON.stringify(["OK", msg[1].id, false, "auth-required: authenticate first"]))
              if (mode === "challenge-on-refusal" || (mode === "always-refuse" && challengeCount === 0)) {
                challenge(ws)
              }
            }
          }
        },
      },
    })
    conn = new Connection(`ws://localhost:${server.port}`, { read: true, write: true })
    let authCount = 0
    conn.on("auth", (ch, relay, cb) => {
      authCount++
      cb({
        id: authCount.toString(16).padStart(64, "a"),
        pubkey: "b".repeat(64),
        created_at: Math.floor(Date.now() / 1000),
        kind: 22242,
        tags: [
          ["relay", relay],
          ["challenge", ch],
        ],
        content: "",
        sig: "c".repeat(128),
      } as NostrEvent)
    })
    return conn
  }

  const eventSends = (id: string) => received.filter(m => m[0] === "EVENT" && m[1].id === id).length

  test("first event on a new connection is sent again after AUTH", async () => {
    const c = startRelay("challenge-on-open")
    await c.connect()
    const ev = makeEvent(1)
    const rsp = await c.publish(ev)
    expect(rsp.ok).toBe(true)
    expect(eventSends(ev.id)).toBe(2)
  })

  test("event refused before a late challenge is sent again after AUTH", async () => {
    const c = startRelay("challenge-on-refusal")
    await c.connect()
    const ev = makeEvent(2)
    const rsp = await c.publish(ev)
    expect(rsp.ok).toBe(true)
    expect(eventSends(ev.id)).toBe(2)
    const kinds = received.map(m => m[0])
    expect(kinds.indexOf("AUTH")).toBeLessThan(kinds.lastIndexOf("EVENT"))
  })

  test("event refused after the relay re-challenges is sent again after the new AUTH", async () => {
    const c = startRelay("challenge-on-open")
    await c.connect()
    const first = makeEvent(3)
    expect((await c.publish(first)).ok).toBe(true)
    const authsBefore = received.filter(m => m[0] === "AUTH").length

    const ws = sockets[0]
    ws.send(JSON.stringify(["AUTH", "challenge-2"]))
    await new Promise(r => setTimeout(r, 200))
    expect(received.filter(m => m[0] === "AUTH").length).toBe(authsBefore + 1)

    const second = makeEvent(4)
    const rsp = await c.publish(second)
    expect(rsp.ok).toBe(true)
  })

  test("a relay that keeps refusing after AUTH gets one resend only", async () => {
    const c = startRelay("always-refuse")
    await c.connect()
    const ev = makeEvent(5)
    const rsp = await c.publish(ev, 1500)
    expect(rsp.ok).toBe(false)
    expect(rsp.message).toStartWith("auth-required")
    expect(eventSends(ev.id)).toBe(2)
  })
})
