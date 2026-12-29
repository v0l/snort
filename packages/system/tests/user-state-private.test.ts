import { describe, expect, test } from "bun:test"
import { NostrPrefix, unixNow } from "@snort/shared"
import {
  DiffSyncTags,
  EventKind,
  type NostrEvent,
  NostrLink,
  PrivateKeySigner,
  type SystemInterface,
  UnknownTag,
  UserState,
} from "../src"

const KEY = "0000000000000000000000000000000000000000000000000000000000000001"
const alice = "a".repeat(64)
const bob = "b".repeat(64)
const APP = "snort"

class RefusingSigner extends PrivateKeySigner {
  refuse = false
  async nip44Decrypt(content: string, key: string) {
    if (this.refuse) throw new Error("User rejected")
    return await super.nip44Decrypt(content, key)
  }
}

async function setup(plain = JSON.stringify([["p", alice]])) {
  const signer = new RefusingSigner(KEY)
  const pubkey = await signer.getPubKey()
  const sign = (kind: EventKind, content: string, tags: Array<Array<string>>, age: number) =>
    signer.sign({ id: "", sig: "", pubkey, kind, created_at: unixNow() - age, content, tags })
  const encrypt = (text: string) => signer.nip44Encrypt(text, pubkey)
  const stored: Array<NostrEvent> = [
    await sign(EventKind.MuteList, await encrypt(plain), [], 60),
    await sign(EventKind.AppData, await encrypt(JSON.stringify({ theme: "dark" })), [["d", APP]], 60),
  ]
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async () => [...published.toReversed(), ...stored.toReversed()],
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface
  const load = async () => {
    const state = new UserState<{ theme: string }>(pubkey, {
      appdataId: APP,
      initAppdata: { theme: "light" },
      encryptAppdata: true,
    })
    await state.init(signer, system)
    return state
  }
  const publishNewer = async (content: string) =>
    stored.push(await sign(EventKind.MuteList, await encrypt(content), [], 30))
  return { signer, system, load, published, publishNewer }
}

const muted = (state: UserState<{ theme: string }>) => state.muted.map(a => a.id)

const privateEdits = {
  mute: (state: UserState<{ theme: string }>) => state.mute(NostrLink.publicKey(bob)),
  unmute: (state: UserState<{ theme: string }>) => state.unmute(NostrLink.publicKey(alice)),
}

describe("private list entries that could not be read are never published over", () => {
  for (const [name, edit] of Object.entries(privateEdits)) {
    test(`${name} publishes nothing while decryption is refused`, async () => {
      const { signer, load, published } = await setup()
      signer.refuse = true
      const state = await load()

      edit(state)

      await expect(state.saveList(EventKind.MuteList)).rejects.toThrow("User rejected")
      await expect(state.saveAll()).rejects.toThrow("User rejected")
      expect(published.filter(e => e.kind === EventKind.MuteList)).toEqual([])
    })
  }

  test("the list is decrypted again when saving after a refusal at login", async () => {
    const { signer, load, published } = await setup()
    signer.refuse = true
    const state = await load()
    signer.refuse = false

    state.mute(NostrLink.publicKey(bob))
    await state.saveList(EventKind.MuteList)

    expect(published).toHaveLength(1)
    expect(muted(await load())).toEqual([alice, bob])
  })

  for (const [name, plain] of Object.entries({
    "encrypted twice": "AmVyeSBsb25nIGNpcGhlcnRleHQ=",
    "an object": "{}",
    "a list of strings": '["p"]',
    "broken JSON": "[[",
  })) {
    test(`saving fails when the content is ${name}`, async () => {
      const { load, published } = await setup(plain)
      const state = await load()

      state.mute(NostrLink.publicKey(bob))

      await expect(state.saveList(EventKind.MuteList)).rejects.toThrow("could not be read")
      expect(published).toEqual([])
    })
  }

  test("a newer list that could not be read is not replaced by the older one", async () => {
    const { signer, system, load, published, publishNewer } = await setup()
    const pubkey = await signer.getPubKey()
    const list = new DiffSyncTags(new NostrLink(NostrPrefix.Event, pubkey, EventKind.MuteList, pubkey), true)
    await list.sync(signer, system)
    signer.refuse = true
    await publishNewer(
      JSON.stringify([
        ["p", alice],
        ["p", bob],
      ]),
    )
    await expect(list.sync(signer, system)).rejects.toThrow("User rejected")

    list.remove(["p", alice], true)

    await expect(list.persist(signer, system)).rejects.toThrow("User rejected")
    expect(published).toEqual([])
    signer.refuse = false
    await list.persist(signer, system)
    expect(muted(await load())).toEqual([bob])
  })

  test("a public entry leaves the unread content as it was", async () => {
    const { signer, load, published } = await setup()
    signer.refuse = true
    const state = await load()

    state.addToList(EventKind.MuteList, new UnknownTag(["word", "spam"]))
    await state.saveList(EventKind.MuteList)

    expect(published).toHaveLength(1)
    signer.refuse = false
    expect(muted(await load())).toEqual([alice])
  })

  test("unread app data is not replaced by the defaults", async () => {
    const { signer, load, published } = await setup()
    signer.refuse = true
    const state = await load()

    state.setAppData({ theme: "blue" })

    await expect(state.saveAppData()).rejects.toThrow("User rejected")
    signer.refuse = false
    await expect(state.saveAppData()).rejects.toThrow("try again")
    expect(state.appdata?.theme).toBe("dark")
    expect(published).toEqual([])

    state.setAppData({ theme: "blue" })
    await state.saveAppData()
    expect((await load()).appdata?.theme).toBe("blue")
  })
})
