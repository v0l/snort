import { afterEach, describe, expect, test } from "bun:test"
import { Connection } from "../src/connection"
import type { NostrEvent } from "../src/nostr"

describe("Connection AUTH on a closing socket", () => {
  let server: ReturnType<typeof Bun.serve> | undefined
  let conn: Connection | undefined

  afterEach(() => {
    conn?.close()
    server?.stop(true)
  })

  test("late AUTH success after close neither throws nor writes on the wire", async () => {
    const seen: Array<any> = []
    let authSeen: (() => void) | undefined
    const authArrived = new Promise<void>(resolve => {
      authSeen = resolve
    })
    server = Bun.serve({
      port: 0,
      fetch(req, srv) {
        if (srv.upgrade(req)) return
        return new Response("not found", { status: 404 })
      },
      websocket: {
        open(ws) {
          ws.send(JSON.stringify(["AUTH", "challenge-1"]))
        },
        message(_ws, data) {
          const msg = JSON.parse(String(data))
          seen.push(msg)
          if (msg[0] === "AUTH") authSeen?.()
        },
      },
    })
    const authEvent = {
      id: "a".repeat(64),
      pubkey: "b".repeat(64),
      created_at: Math.floor(Date.now() / 1000),
      kind: 22242,
      tags: [],
      content: "",
      sig: "c".repeat(128),
    } as NostrEvent

    conn = new Connection(`ws://localhost:${server.port}`, { read: true, write: true })
    conn.on("auth", (_c, _r, cb) => cb(authEvent))
    await conn.connect()
    conn.request(["REQ", "sub1", { kinds: [1], limit: 1 }])
    await authArrived
    const reply = conn.EventsCallback.get(authEvent.id)
    expect(reply).toBeDefined()

    conn.Socket?.close()
    Object.defineProperty(conn.Socket, "readyState", { value: WebSocket.CLOSING, configurable: true })
    expect(conn.Socket?.readyState).toBe(WebSocket.CLOSING)
    expect(conn.isOpen).toBe(false)
    const before = seen.length

    expect(() => reply!(["OK", authEvent.id, true, ""])).not.toThrow()
    expect(conn.Authed).toBe(false)
    await new Promise(resolve => setTimeout(resolve, 100))
    expect(seen.length).toBe(before)
  })
})
