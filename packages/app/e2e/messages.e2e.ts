import { sha256 } from "@snort/shared"
import { EventBuilder, EventKind, PrivateKeySigner } from "@snort/system"

import { expect, test } from "./support/test"
import { alice, bob, dave } from "./support/world"

test.describe("messages page", () => {
  test("opens for a new key without messages", async ({ page, login }) => {
    const signer = new PrivateKeySigner(sha256("snort-e2e-no-messages"))
    await login({ ...alice, nsec: signer.privateKey, pubkey: signer.getPubKey() })
    await page.goto("/messages")
    await expect(page.getByText("No messages yet. Start a new chat to say hello.")).toBeVisible()
    await expect(page.getByText("Something went wrong.")).toHaveCount(0)
  })

  test("opens with kind 4, gift wrapped and note to self messages", async ({ page, relay, login }) => {
    const kind4 = new EventBuilder().kind(EventKind.DirectMessage).content("AAAA?iv=AAAA").tag(["p", alice.pubkey])
    relay.events.push(await kind4.buildAndSign(bob.signer))
    const note = alice.publisher.createUnsigned(EventKind.ChatRumor, "remember this", eb => eb.tag(["p", alice.pubkey]))
    relay.events.push(await alice.publisher.giftWrap(await alice.publisher.sealRumor(note, alice.pubkey), alice.pubkey))
    await login()
    await page.goto("/messages")
    await expect(page.getByText(bob.displayName).first()).toBeVisible()
    await expect(page.getByText("Something went wrong.")).toHaveCount(0)
  })

  test("a malformed gift wrap from a stranger does not break the page", async ({ page, relay, login }) => {
    const rumor = dave.publisher.createUnsigned(EventKind.ChatRumor, "hi", eb => eb.tag(["p", alice.pubkey]))
    const seal = await dave.publisher.sealRumor({ ...rumor, tags: [["p"]] }, alice.pubkey)
    relay.events.push(await dave.publisher.giftWrap(seal, alice.pubkey))
    await login()
    await page.goto("/messages")
    await expect(page.getByText(bob.displayName).first()).toBeVisible()
    await page.waitForTimeout(1_000)
    await expect(page.getByText("Something went wrong.")).toHaveCount(0)
    await expect(page.getByText(bob.displayName).first()).toBeVisible()
  })
})
