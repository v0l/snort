import { describe, expect, test } from "bun:test"
import { unixNow } from "@snort/shared"
import {
  EventKind,
  type EventSigner,
  type NostrEvent,
  NostrLink,
  PrivateKeySigner,
  type RequestBuilder,
  type SystemInterface,
  UserState,
} from "../src"

const KEY = "0000000000000000000000000000000000000000000000000000000000000001"
const signer = new PrivateKeySigner(KEY)
const pubkey = signer.getPubKey()

async function stored(kind: EventKind, content: string, tags: Array<Array<string>> = []) {
  return await signer.sign({ id: "", sig: "", pubkey, kind, created_at: unixNow() - 60, content, tags })
}

interface SetupOptions {
  signer?: EventSigner | null
  withAppdata?: boolean
  earlyChange?: { theme: string }
  contacts?: Array<Array<string>>
}

async function setup(options: SetupOptions = {}) {
  const { signer: stateSigner = signer, withAppdata = true, earlyChange, contacts = [["p", "a".repeat(64)]] } = options
  const events = [
    await stored(EventKind.ContactList, "", contacts),
    await stored(EventKind.Relays, "", [["r", "wss://a.example/"]]),
    await stored(EventKind.MuteList, await signer.nip44Encrypt(JSON.stringify([["p", "b".repeat(64)]]), pubkey)),
    await stored(EventKind.AppData, await signer.nip44Encrypt(JSON.stringify({ theme: "system" }), pubkey), [
      ["d", "snort"],
    ]),
  ]
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async (rb: RequestBuilder) => {
      const kinds = rb.buildRaw().flatMap(f => f.kinds ?? [])
      return events.filter(e => kinds.includes(e.kind) && (withAppdata || e.kind !== EventKind.AppData))
    },
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface
  const state = new UserState<{ theme: string }>(pubkey, {
    appdataId: "snort",
    initAppdata: { theme: "system" },
    encryptAppdata: true,
  })
  state.checkIsStandardList(EventKind.BookmarksList)
  const init = state.init(stateSigner ?? undefined, system)
  if (earlyChange) state.setAppData(earlyChange)
  await init
  return { state, published, system }
}

describe("UserState saving", () => {
  test("unsaved changes are pending until they are saved", async () => {
    const { state, published } = await setup()
    expect(state.pendingChanges).toBe(0)

    state.setAppData({ theme: "light" })
    expect(state.pendingChanges).toBe(1)

    await state.saveAppData()
    expect(state.pendingChanges).toBe(0)
    expect(JSON.parse(await signer.nip44Decrypt(published[0].content, pubkey))).toEqual({ theme: "light" })
  })

  test("a change made while saving stays pending", async () => {
    const { state } = await setup()

    state.setAppData({ theme: "light" })
    const saving = state.saveAppData()
    state.setAppData({ theme: "dark" })
    await saving

    expect(state.pendingChanges).toBe(1)
  })

  test("app data that cannot be decrypted is never pending", async () => {
    const refusing = new PrivateKeySigner(KEY)
    refusing.nip44Decrypt = async () => {
      throw new Error("Rejected")
    }
    const { state } = await setup({ signer: refusing })

    state.setAppData({ theme: "light" })
    expect(state.pendingChanges).toBe(0)
  })

  test("the first app data of an account is pending until it is saved", async () => {
    const { state, published } = await setup({ withAppdata: false })
    expect(state.pendingChanges).toBe(0)

    state.setAppData({ theme: "light" })
    expect(state.pendingChanges).toBe(1)

    await state.saveAll()
    expect(state.pendingChanges).toBe(0)
    expect(published.map(e => e.kind)).toEqual([EventKind.AppData])
    expect(JSON.parse(await signer.nip44Decrypt(published[0].content, pubkey))).toEqual({ theme: "light" })
  })

  test("a change made while the sync finds no app data is pending", async () => {
    const { state } = await setup({ withAppdata: false, earlyChange: { theme: "light" } })
    expect(state.pendingChanges).toBe(1)
  })

  test("nothing is pending without a signer", async () => {
    const { state } = await setup({ signer: null, withAppdata: false })
    state.setAppData({ theme: "light" })
    expect(state.pendingChanges).toBe(0)
  })

  test("saveAll only publishes what changed", async () => {
    const { state, published } = await setup()

    state.setAppData({ theme: "light" })
    await state.saveAll()

    expect(published.map(e => e.kind)).toEqual([EventKind.AppData])
  })

  test("saveAll does not publish a contact list with duplicate tags again", async () => {
    const follow = ["p", "a".repeat(64)]
    const { state, published } = await setup({ contacts: [follow, follow] })

    state.setAppData({ theme: "light" })
    await state.saveAll()

    expect(published.map(e => e.kind)).toEqual([EventKind.AppData])
  })

  test("saveAll does not publish lists that are already saved", async () => {
    const { state, published } = await setup()
    state.follow(NostrLink.publicKey("c".repeat(64)))
    await state.saveContacts()
    state.addRelay("wss://b.example/", { read: true, write: true })
    await state.saveRelays()
    state.mute(NostrLink.publicKey("d".repeat(64)))
    await state.saveList(EventKind.MuteList)
    published.length = 0

    state.setAppData({ theme: "light" })
    await state.saveAll()

    expect(published.map(e => e.kind)).toEqual([EventKind.AppData])
  })

  test("saveAll publishes list changes made while the list was being saved", async () => {
    const { state, published } = await setup()
    state.mute(NostrLink.publicKey("c".repeat(64)))
    const saving = state.saveList(EventKind.MuteList)
    state.mute(NostrLink.publicKey("d".repeat(64)))
    await saving
    published.length = 0

    await state.saveAll()

    expect(published.map(e => e.kind)).toEqual([EventKind.MuteList])
    const muted = JSON.parse(await signer.nip44Decrypt(published[0].content, pubkey))
    expect(muted.map((t: Array<string>) => t[1][0])).toEqual(["b", "c", "d"])
  })

  test("saveAll publishes a list again after its save failed", async () => {
    const { state, published, system } = await setup()
    const broadcast = system.BroadcastEvent
    system.BroadcastEvent = async () => {
      throw new Error("Offline")
    }
    state.follow(NostrLink.publicKey("c".repeat(64)))
    await expect(state.saveContacts()).rejects.toThrow("Offline")
    system.BroadcastEvent = broadcast

    await state.saveAll()

    expect(published.map(e => e.kind)).toEqual([EventKind.ContactList])
  })
})
