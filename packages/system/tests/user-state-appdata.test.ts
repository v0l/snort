import { describe, expect, test } from "bun:test"
import { unixNow } from "@snort/shared"
import { EventKind, type NostrEvent, PrivateKeySigner, type SystemInterface, UserState } from "../src"

const KEY = "0000000000000000000000000000000000000000000000000000000000000001"

interface Data {
  theme: string
  language: string
}

const saved: Data = { theme: "dark", language: "de" }
const defaults: Data = { theme: "system", language: "en" }

async function setup(
  options: { exists?: boolean; fetch?: Promise<void>; decrypt?: Promise<void>; locked?: boolean } = {},
) {
  const signer = new PrivateKeySigner(KEY)
  const pubkey = await signer.getPubKey()
  const existing = await signer.sign({
    id: "",
    sig: "",
    pubkey,
    kind: EventKind.AppData,
    created_at: unixNow() - 60,
    content: await signer.nip44Encrypt(JSON.stringify(saved), pubkey),
    tags: [["d", "snort"]],
  })
  const published: Array<NostrEvent> = []
  const system = {
    Fetch: async () => {
      await options.fetch
      return (options.exists ?? true) ? [existing] : []
    },
    BroadcastEvent: async (ev: NostrEvent) => {
      published.push(ev)
      return []
    },
  } as unknown as SystemInterface

  const decrypt = signer.nip44Decrypt.bind(signer)
  signer.nip44Decrypt = async (content, key) => {
    await options.decrypt
    return await decrypt(content, key)
  }

  const state = new UserState<Data>(pubkey, { appdataId: "snort", initAppdata: defaults, encryptAppdata: true })
  const init = state.init(options.locked ? undefined : signer, system)
  const read = async (ev: NostrEvent) => JSON.parse(await decrypt(ev.content, pubkey)) as Data
  return { state, init, published, read, signer, system }
}

async function save(state: UserState<Data>) {
  state.setAppData({ ...state.appdata!, theme: "light" })
  await state.saveAppData()
}

const never = new Promise<void>(() => {})

describe("UserState app data", () => {
  test("saving before the relays answer publishes nothing", async () => {
    const { state, published } = await setup({ fetch: never })

    expect(state.appdataSynced).toBe(false)
    await expect(save(state)).rejects.toThrow()
    expect(published).toEqual([])
  })

  test("saving while decryption is pending publishes nothing", async () => {
    const { state, published } = await setup({ decrypt: never })
    await Bun.sleep(10)

    expect(state.appdataSynced).toBe(false)
    await expect(save(state)).rejects.toThrow()
    expect(published).toEqual([])
  })

  test("saving after a refused decryption publishes nothing", async () => {
    const refused = Promise.reject(new Error("refused"))
    refused.catch(() => {})
    const { state, init, published } = await setup({ decrypt: refused })
    await init

    expect(state.appdataSynced).toBe(true)
    await expect(save(state)).rejects.toThrow()
    expect(published).toEqual([])
  })

  test("saving after the sync keeps the other saved values", async () => {
    const { state, init, published, read } = await setup()
    let notified = false
    state.on("change", () => {
      notified = state.appdataSynced
    })
    await init
    await save(state)
    await save(state)

    expect(notified).toBe(true)
    expect(published).toHaveLength(2)
    expect(await read(published[1])).toEqual({ theme: "light", language: "de" })
  })

  test("a signer that arrives after init loads the saved values", async () => {
    const { state, init, published, read, signer, system } = await setup({ locked: true })
    await init
    await state.init(signer, system)
    await save(state)

    expect(await read(published[0])).toEqual({ theme: "light", language: "de" })
  })

  test("saving publishes a first version when none exists", async () => {
    const { state, init, published, read } = await setup({ exists: false })
    await init
    await save(state)

    expect(await read(published[0])).toEqual({ theme: "light", language: "en" })
  })
})
