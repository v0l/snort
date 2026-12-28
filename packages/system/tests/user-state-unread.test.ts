import { describe, expect, test } from "bun:test"
import { unixNow } from "@snort/shared"
import { EventKind, type NostrEvent, PrivateKeySigner, type SystemInterface, UserState } from "../src"

const KEY = "0000000000000000000000000000000000000000000000000000000000000001"
const LEGACY = JSON.stringify({
  "wss://a.example/": { read: true, write: true },
  "wss://b.example/": { read: true, write: false },
})

type ReadResult = "empty" | "failed"

async function setup(read: ReadResult, contactContent?: string, lateRelayList?: NostrEvent) {
  let initialised = false
  const signer = new PrivateKeySigner(KEY)
  const pubkey = await signer.getPubKey()
  const contacts =
    contactContent === undefined
      ? undefined
      : await signer.sign({
          id: "",
          sig: "",
          pubkey,
          kind: EventKind.ContactList,
          created_at: unixNow() - 10,
          content: contactContent,
          tags: [["p", pubkey]],
        })
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async () => {
      if (read === "failed") throw new Error("no relay answered")
      return [contacts, initialised ? lateRelayList : undefined].filter(e => e !== undefined)
    },
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface

  const state = new UserState(pubkey)
  state.checkIsStandardList(EventKind.MuteList)
  state.checkIsStandardList(EventKind.BlossomServerList)
  await state.init(signer, system)
  initialised = true
  return { state, published }
}

const relayTags = (published: Array<NostrEvent>) =>
  published.filter(e => e.kind === EventKind.Relays).map(e => e.tags.filter(t => t[0] === "r"))

describe("UserState never publishes over a list it did not read", () => {
  test("login publishes nothing when the relay list is missing", async () => {
    const { state, published } = await setup("empty", LEGACY)

    expect(published).toEqual([])
    expect(state.pendingChanges).toBe(0)
    expect(state.relays?.map(r => r.url)).toEqual(["wss://a.example/", "wss://b.example/"])
  })

  for (const read of ["empty", "failed"] as const) {
    test(`saving everything without changes publishes nothing after a ${read} read`, async () => {
      const { state, published } = await setup(read)

      await state.saveAll()

      expect(published).toEqual([])
    })
  }

  test("adding a relay keeps the relays from the contact list", async () => {
    const { state, published } = await setup("empty", LEGACY)

    state.addRelay("wss://c.example/", { read: true, write: true })
    await state.saveRelays()

    expect(relayTags(published)).toEqual([
      [
        ["r", "wss://a.example/"],
        ["r", "wss://b.example/", "read"],
        ["r", "wss://c.example/"],
      ],
    ])
  })

  test("removing a relay keeps the other relays from the contact list", async () => {
    const { state, published } = await setup("empty", LEGACY)

    state.removeRelay("wss://a.example/")
    await state.saveRelays()

    expect(relayTags(published)).toEqual([[["r", "wss://b.example/", "read"]]])
  })

  test("a relay list found only when saving is edited without the contact list relays", async () => {
    const signer = new PrivateKeySigner(KEY)
    const list = await signer.sign({
      id: "",
      sig: "",
      pubkey: await signer.getPubKey(),
      kind: EventKind.Relays,
      created_at: unixNow() - 5,
      content: "",
      tags: [["r", "wss://real.example/"]],
    })
    const { state, published } = await setup("empty", LEGACY, list)

    state.addRelay("wss://c.example/", { read: true, write: true })
    await state.saveRelays()

    expect(relayTags(published)).toEqual([
      [
        ["r", "wss://real.example/"],
        ["r", "wss://c.example/"],
      ],
    ])
  })

  test("an edit is not published while the relay list cannot be read", async () => {
    const { state, published } = await setup("failed")

    state.addRelay("wss://c.example/", { read: true, write: true })

    await expect(state.saveRelays()).rejects.toThrow("no relay answered")
    expect(published).toEqual([])
  })

  test("a removed contact list relay stays removed after a later edit", async () => {
    const { state, published } = await setup("empty", LEGACY)

    state.removeRelay("wss://a.example/")
    state.addRelay("wss://c.example/", { read: true, write: true })
    await state.saveRelays()

    expect(relayTags(published)).toEqual([
      [
        ["r", "wss://b.example/", "read"],
        ["r", "wss://c.example/"],
      ],
    ])
  })
})
