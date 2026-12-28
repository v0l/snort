import { EventKind, expect, test } from "./support/test"
import { alice, RelayUrl } from "./support/world"
import { EventBuilder } from "@snort/system"

test("login without a relay list publishes none", async ({ page, relay, login }) => {
  const old = relay.events.find(e => e.kind === EventKind.ContactList && e.pubkey === alice.pubkey)!
  const builder = new EventBuilder()
    .kind(EventKind.ContactList)
    .content(JSON.stringify({ [RelayUrl]: { read: true, write: true } }))
    .createdAt(old.created_at)
  for (const tag of old.tags) builder.tag(tag)
  const contacts = await builder.buildAndSign(alice.signer)
  const replaced = [EventKind.ContactList, EventKind.Relays]
  relay.events = relay.events.filter(e => !(e.pubkey === alice.pubkey && replaced.includes(e.kind)))
  relay.add(contacts)

  await login()
  await page.waitForTimeout(5_000)

  expect(relay.events.filter(e => e.kind === EventKind.Relays && e.pubkey === alice.pubkey)).toEqual([])
})
