import { describe, expect, test } from "bun:test"
import type { CachedBase, CacheRelay, NostrEvent, TaggedNostrEvent } from "@snort/system"
import { WorkerBaseCache } from "../src/Cache/worker-cached"

type Entry = CachedBase

const relay: CacheRelay = {
  event: async ev => ({ ok: true, id: ev.id, relay: "", event: ev }),
  query: async () => [{ pubkey: "a" } as TaggedNostrEvent],
  delete: async () => [],
}

class TestCache extends WorkerBaseCache<Entry> {
  constructor() {
    super(0, relay)
  }
  name() {
    return "test"
  }
  maxSize() {
    return 10
  }
  mapper(ev: NostrEvent): Entry {
    return { pubkey: ev.pubkey, created: 1, loaded: 1 }
  }
  load() {
    return this.preloadTable("test", { kinds: [0] })
  }
}

const entry = { pubkey: "a", created: 1, loaded: 1 }

const fills: Record<string, (c: TestCache) => Promise<unknown>> = {
  get: c => c.get("a"),
  bulkGet: c => c.bulkGet(["a"]),
  buffer: c => c.buffer(["a"]),
  preload: c => c.load(),
  set: c => c.set(entry),
  bulkSet: c => c.bulkSet([entry]),
  update: c => c.update(entry),
}

describe("WorkerBaseCache notifies key subscribers", () => {
  for (const [name, fill] of Object.entries(fills)) {
    test(`when ${name} fills an entry`, async () => {
      const cache = new TestCache()
      let seen: Entry | undefined
      cache.subscribe("a", () => {
        seen = cache.getFromCache("a")
      })
      await fill(cache)
      expect(seen?.pubkey).toBe("a")
    })
  }
})
