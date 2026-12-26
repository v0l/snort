import { describe, expect, test } from "bun:test"
import { NostrPrefix } from "@snort/shared"
import { EventKind } from "../src"
import { EventBuilder } from "../src/event-builder"
import { NostrLink } from "../src/nostr-link"

const Pubkey = "a".repeat(64)
const Other = "b".repeat(64)

function builder() {
  return new EventBuilder().kind(EventKind.TextNote).pubKey(Pubkey)
}

function tagsNamed(eb: EventBuilder, name: string) {
  return eb.build().tags.filter(t => t[0] === name)
}

describe("EventBuilder", () => {
  test("skips a tag that is already present", () => {
    const eb = builder().tag(["p", Other]).tag(["p", Other])
    expect(tagsNamed(eb, "p")).toEqual([["p", Other]])
  })

  test("keeps tags that differ in value or length", () => {
    const tags = [
      ["p", Pubkey],
      ["p", Other],
      ["p", Other, "wss://relay.example.com"],
    ]
    const eb = builder()
    for (const t of tags) eb.tag(t)
    expect(tagsNamed(eb, "p")).toEqual(tags)
  })

  test("adds one t tag for a hashtag repeated in the content", () => {
    const eb = builder().content("gm #nostr #Nostr").processContent()
    expect(tagsNamed(eb, "t")).toEqual([["t", "nostr"]])
  })

  test("adds one p tag for a profile mentioned twice in the content", () => {
    const npub = new NostrLink(NostrPrefix.PublicKey, Other).encode()
    const eb = builder().content(`@${npub} and @${npub}`).processContent()
    expect(tagsNamed(eb, "p")).toEqual([["p", Other]])
  })
})
