import type { Page } from "@playwright/test"
import { EventBuilder, EventKind, type NostrEvent } from "@snort/system"
import { unixNow } from "@snort/shared"

import { expect, test } from "./support/test"
import { alice } from "./support/world"
import type { FakeRelay } from "./support/relay"

const after = (page: Page, heading: string, selector: string) =>
  page.getByRole("heading", { name: heading, exact: true }).locator(`xpath=following::${selector}[1]`)

async function loginWithSlowExtension(page: Page, relay: FakeRelay) {
  const content = JSON.stringify({ preferences: { defaultRootTab: "global", theme: "dark" } })
  relay.add(
    await new EventBuilder()
      .kind(EventKind.AppData)
      .content(await alice.signer.nip44Encrypt(content, alice.pubkey))
      .tag(["d", "snort"])
      .createdAt(unixNow() - 60)
      .buildAndSign(alice.signer),
  )

  let answer: (accept: boolean) => void = () => {}
  const answered = new Promise<boolean>(resolve => {
    answer = resolve
  })
  await page.exposeFunction("extSign", (ev: NostrEvent) => alice.signer.sign(ev))
  await page.exposeFunction("extEncrypt", (key: string, text: string) => alice.signer.nip44Encrypt(text, key))
  await page.exposeFunction("extDecrypt", async (key: string, text: string) => {
    if (!(await answered)) throw new Error("User rejected the request")
    return await alice.signer.nip44Decrypt(text, key)
  })
  await page.addInitScript(pubkey => {
    const w = window as unknown as Record<string, (...args: Array<unknown>) => Promise<unknown>>
    Object.assign(window, {
      nostr: {
        getPublicKey: async () => pubkey,
        signEvent: (ev: unknown) => w.extSign(ev),
        nip44: {
          encrypt: (key: string, text: string) => w.extEncrypt(key, text),
          decrypt: (key: string, text: string) => w.extDecrypt(key, text),
        },
      },
    })
  }, alice.pubkey)

  await page.goto("/login")
  await page.getByRole("button", { name: "Sign in with Nostr Extension" }).click()
  await expect(page.getByRole("button", { name: "New Note" })).toBeVisible()
  await page.goto("/settings/preferences")
  return answer
}

const appData = (relay: FakeRelay) => relay.published.filter(e => e.kind === EventKind.AppData)

for (const [size, viewport] of [
  ["desktop", { width: 1280, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const) {
  test(`preferences cannot be changed while app data is loading, ${size}`, async ({ page, relay }, info) => {
    const answer = await loginWithSlowExtension(page, relay)
    await page.setViewportSize(viewport)
    const theme = after(page, "Theme", "select")
    await expect(theme).toBeDisabled()
    await expect(page.getByRole("button", { name: "Save" }).first()).toBeDisabled()
    await page.screenshot({ path: info.outputPath("loading.png") })

    answer(true)
    await expect(theme).toBeEnabled()
    await expect(theme).toHaveValue("dark")
    await theme.selectOption("light")
    await page.getByRole("button", { name: "Save" }).first().click()
    await expect.poll(() => appData(relay).length).toBe(1)
    const data = JSON.parse(await alice.signer.nip44Decrypt(appData(relay)[0].content, alice.pubkey))
    expect(data.preferences).toMatchObject({ theme: "light", defaultRootTab: "global" })
  })

  test(`a refused decryption blocks saving and says so, ${size}`, async ({ page, relay }, info) => {
    const answer = await loginWithSlowExtension(page, relay)
    await page.setViewportSize(viewport)
    answer(false)
    await expect(after(page, "Theme", "select")).toBeEnabled()
    await page.getByRole("button", { name: "Save" }).first().click()
    await expect(page.getByText("Your preferences could not be saved").first()).toBeVisible()
    await page.screenshot({ path: info.outputPath("refused.png") })
    expect(appData(relay)).toEqual([])
  })
}
