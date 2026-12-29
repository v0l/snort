import type { Page } from "@playwright/test"

import { EventKind, expect, expectPublished, icon, noteCard, test } from "./support/test"
import { alice, bob, carol } from "./support/world"

declare global {
  var signerCall: (method: string, ...args: Array<string>) => Promise<unknown>
}

async function loginWithExtension(page: Page) {
  const extension = { refuse: true }
  await page.exposeFunction("signerCall", async (method: string, a: string, b: string) => {
    switch (method) {
      case "getPublicKey":
        return alice.pubkey
      case "signEvent":
        return await alice.signer.sign(JSON.parse(a))
      case "encrypt":
        return await alice.signer.nip44Encrypt(b, a)
      case "decrypt":
        if (extension.refuse) throw new Error("User rejected")
        return await alice.signer.nip44Decrypt(b, a)
    }
  })
  await page.addInitScript(() => {
    const nip = {
      encrypt: (key: string, text: string) => signerCall("encrypt", key, text),
      decrypt: (key: string, text: string) => signerCall("decrypt", key, text),
    }
    Object.assign(window, {
      nostr: {
        getPublicKey: () => signerCall("getPublicKey"),
        signEvent: (ev: unknown) => signerCall("signEvent", JSON.stringify(ev)),
        nip04: nip,
        nip44: nip,
      },
    })
  })
  await page.goto("/login")
  await page.getByRole("button", { name: /extension/i }).click()
  await expect(page.getByRole("button", { name: "New Note" })).toBeVisible()
  return extension
}

test("muting keeps the mute list when decryption was refused", async ({ page, relay }) => {
  const stored = await alice.signer.sign({
    id: "",
    sig: "",
    pubkey: alice.pubkey,
    kind: EventKind.MuteList,
    created_at: Math.floor(Date.now() / 1000) - 60,
    content: await alice.signer.nip44Encrypt(JSON.stringify([["p", carol.pubkey]]), alice.pubkey),
    tags: [],
  })
  relay.add(stored)
  const extension = await loginWithExtension(page)
  await page.goto("/following")
  const muteBob = async () => {
    await icon(noteCard(page, "Hello from Bob"), "dots").first().click()
    await page.getByRole("menuitem", { name: "Mute" }).click()
  }

  await muteBob()
  await expect(page.getByText("Could not save your mute list: User rejected")).toBeVisible()
  expect(relay.published.filter(e => e.kind === EventKind.MuteList)).toEqual([])
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
    [412, 900],
  ]) {
    await page.setViewportSize({ width, height })
    await page.screenshot({ path: test.info().outputPath(`mute-error-${width}.png`) })
  }
  await page.setViewportSize({ width: 1280, height: 800 })

  extension.refuse = false
  await muteBob()
  const ev = await expectPublished(relay, e => e.kind === EventKind.MuteList)
  const tags = JSON.parse(await alice.signer.nip44Decrypt(ev.content, alice.pubkey))
  expect(tags).toEqual([
    ["p", carol.pubkey],
    ["p", bob.pubkey],
  ])
})
