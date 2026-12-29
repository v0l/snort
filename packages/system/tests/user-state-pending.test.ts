import { describe, expect, test } from "bun:test"
import { unixNow } from "@snort/shared"
import {
  EventKind,
  type NostrEvent,
  NostrLink,
  PrivateKeySigner,
  type RequestBuilder,
  type SystemInterface,
  UnknownTag,
  UserState,
} from "../src"

const KEY = "0000000000000000000000000000000000000000000000000000000000000002"
const OTHER = "a".repeat(64)

type State = UserState<{ v: number }>

const edits: Array<[string, (state: State) => unknown]> = [
  ["relay added", s => s.addRelay("wss://new.example/", { read: true, write: true })],
  ["relay updated", s => s.updateRelay("wss://a.example/", { read: true, write: false })],
  ["relay removed", s => s.removeRelay("wss://a.example/")],
  ["follow added", s => s.follow(NostrLink.publicKey("b".repeat(64)))],
  ["follow removed", s => s.unfollow(NostrLink.publicKey(OTHER))],
  ["follows replaced", s => s.replaceFollows([])],
  ["muted", s => s.mute(NostrLink.publicKey("c".repeat(64)))],
  ["list item added", s => s.addToList(EventKind.BlossomServerList, new UnknownTag(["server", "https://b.example/"]))],
  [
    "list item removed",
    s => s.removeFromList(EventKind.BlossomServerList, new UnknownTag(["server", "https://a.example/"])),
  ],
]

async function setup() {
  const signer = new PrivateKeySigner(KEY)
  const pubkey = await signer.getPubKey()
  const sign = (kind: EventKind, tags: Array<Array<string>>) =>
    signer.sign({ id: "", sig: "", pubkey, kind, tags, content: "", created_at: unixNow() - 10 })
  const existing = [
    await sign(EventKind.Relays, [
      ["r", "wss://a.example/"],
      ["r", "wss://c.example/"],
    ]),
    await sign(EventKind.ContactList, [["p", OTHER]]),
    await sign(EventKind.BlossomServerList, [
      ["server", "https://a.example/"],
      ["server", "https://d.example/"],
      ["server", "https://d.example/"],
    ]),
  ]
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async (rb: RequestBuilder) => {
      const kinds = rb.buildRaw().flatMap(f => f.kinds ?? [])
      return existing.filter(e => kinds.includes(e.kind))
    },
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface
  const state: State = new UserState<{ v: number }>(pubkey, {
    appdataId: "snort",
    initAppdata: { v: 1 },
    encryptAppdata: false,
  })
  state.checkIsStandardList(EventKind.BlossomServerList)
  await state.init(signer, system)
  return { state, published }
}

describe("UserState pending changes", () => {
  test.each(edits)("%s is pending until saved", async (_, edit) => {
    const { state, published } = await setup()
    expect(state.pendingChanges).toBe(0)

    await edit(state)
    expect(state.relays?.length).toBeGreaterThan(0)
    expect(state.pendingChanges).toBe(1)

    await state.saveAll()
    expect(published.length).toBeGreaterThan(0)
    expect(state.pendingChanges).toBe(0)
  })

  test("duplicate tags in a synced list are not a pending change", async () => {
    const { state } = await setup()
    expect(state.pendingChanges).toBe(0)
  })

  test("saveRelays clears a pending relay change", async () => {
    const { state } = await setup()
    state.addRelay("wss://new.example/", { read: true, write: true })
    await state.saveRelays()
    expect(state.pendingChanges).toBe(0)
  })
})
