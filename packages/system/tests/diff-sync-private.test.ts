import { describe, expect, test } from "bun:test"
import { unixNow } from "@snort/shared"
import {
  EventKind,
  type NostrEvent,
  NostrLink,
  PrivateKeySigner,
  type SystemInterface,
  UnknownTag,
  UserState,
} from "../src"

const signer = new PrivateKeySigner("0000000000000000000000000000000000000000000000000000000000000001")
const pubkey = signer.getPubKey()
const alice = "a".repeat(64)
const bob = "b".repeat(64)

async function setup() {
  const stored = await signer.sign({
    id: "",
    sig: "",
    pubkey,
    kind: EventKind.MuteList,
    created_at: unixNow() - 60,
    content: await signer.nip44Encrypt(JSON.stringify([["p", alice]]), pubkey),
    tags: [],
  })
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async () => [published.at(-1) ?? stored],
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface
  const load = async () => {
    const state = new UserState(pubkey)
    await state.init(signer, system)
    return state
  }
  return { load }
}

const muted = (state: UserState<unknown>) => state.muted.map(a => a.id)

describe("private list entries", () => {
  test("saving a public entry keeps the private ones", async () => {
    const { load } = await setup()
    const state = await load()

    state.addToList(EventKind.MuteList, new UnknownTag(["word", "spam"]))
    await state.saveList(EventKind.MuteList)

    expect(muted(state)).toEqual([alice])
    const reloaded = await load()
    expect(muted(reloaded)).toEqual([alice])
    expect(reloaded.getList(EventKind.MuteList).map(a => a.toEventTag())).toEqual([["word", "spam"]])
  })

  test("private entries can still be added after a public one", async () => {
    const { load } = await setup()
    const state = await load()

    state.addToList(EventKind.MuteList, new UnknownTag(["word", "spam"]))
    await state.saveList(EventKind.MuteList)
    state.mute(NostrLink.publicKey(bob))
    await state.saveList(EventKind.MuteList)

    expect(muted(await load())).toEqual([alice, bob])
  })
})
