import { beforeEach, describe, expect, test } from "bun:test"
import { sha256 } from "@snort/shared"
import { EventKind, EventPublisher, PrivateKeySigner } from "@snort/system"

import { GiftsCache } from "../src/Cache"
import { Nip17Chats } from "../src/chat/nip17"
import { matchesQuery, previewText, sortMessages, splitChats } from "../src/Pages/Messages/chatList"

function publisher(name: string) {
  const signer = new PrivateKeySigner(sha256(name))
  return new EventPublisher(signer, signer.getPubKey())
}

const me = publisher("malformed-me")
const sender = publisher("malformed-sender")

const rumor = (over: Record<string, unknown> = {}) => ({
  kind: EventKind.ChatRumor,
  pubkey: sender.pubKey,
  created_at: 1_700_000_000,
  content: "hello",
  tags: [["p", me.pubKey]],
  padding: "x".repeat(200),
  ...over,
})

const wrapInner = (inner: unknown) => sender.giftWrap(inner as never, me.pubKey)
const wrapRumor = async (r: unknown) => wrapInner(await sender.sealRumor(r as never, me.pubKey))
const seal = () => sender.sealRumor(rumor() as never, me.pubKey)

const malformed: Record<string, () => Promise<unknown>> = {
  "null seal": () => wrapInner(null),
  "empty seal": () => wrapInner({}),
  "seal without pubkey": async () => wrapInner({ ...(await seal()), pubkey: undefined }),
  "seal without content": async () => wrapInner({ ...(await seal()), content: undefined }),
  "null rumor": () => wrapRumor(null),
  "rumor without tags": () => wrapRumor(rumor({ tags: undefined })),
  "rumor with object tags": () => wrapRumor(rumor({ tags: {} })),
  "rumor with a null tag": () => wrapRumor(rumor({ tags: [null] })),
  "p tag without a value": () => wrapRumor(rumor({ tags: [["p"]] })),
  "p tag with a short key": () => wrapRumor(rumor({ tags: [["p", "abcd"]] })),
  "p tag that is not hex": () => wrapRumor(rumor({ tags: [["p", "z".repeat(64)]] })),
  "subject that is not text": () =>
    wrapRumor(
      rumor({
        tags: [
          ["p", me.pubKey],
          ["subject", 5],
        ],
      }),
    ),
  "content that is not text": () => wrapRumor(rumor({ content: { a: 1 } })),
  "created_at that is not a number": () => wrapRumor(rumor({ created_at: "soon" })),
}

async function receive(...evs: Array<unknown>) {
  await Nip17Chats.processEvents(me, evs as never)
}

async function renderChats() {
  const chats = Nip17Chats.listChats(me.pubKey)
  splitChats(chats, me.pubKey, () => 1)
  for (const c of chats) {
    matchesQuery([c.title, ...c.participants.map(p => p.id)], "x")
    for (const m of sortMessages(c.messages)) previewText(await m.decrypt(me))
  }
  return chats
}

describe("malformed gift wraps", () => {
  beforeEach(() => GiftsCache.clear())

  for (const [name, build] of Object.entries(malformed)) {
    test(`${name} does not break the chat list or hide valid messages`, async () => {
      await receive(await build(), await wrapRumor(rumor()))
      const chats = await renderChats()
      expect(chats.flatMap(c => c.participants.map(p => p.id))).toContain(sender.pubKey)
    })
  }

  test("a note to self does not produce a chat without participants", async () => {
    const own = await me.sealRumor(rumor({ pubkey: me.pubKey }) as never, me.pubKey)
    await receive(await me.giftWrap(own, me.pubKey))
    expect((await renderChats()).filter(c => c.participants.length === 0)).toEqual([])
  })
})
