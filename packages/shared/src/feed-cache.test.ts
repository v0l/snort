import { describe, expect, test } from "bun:test"
import type { CacheStore } from "./cache-store"
import { FeedCache } from "./feed-cache"

type Entry = { id: string }

const store: CacheStore<Entry> = {
  keys: async () => ["a"],
  get: async id => ({ id }),
  bulkGet: async ids => ids.map(id => ({ id })),
  put: async () => {},
  bulkPut: async () => {},
  clear: async () => {},
}

class TestCache extends FeedCache<Entry> {
  constructor() {
    super("test", store)
  }
  key(of: Entry) {
    return of.id
  }
  takeSnapshot() {
    return [...this.cache.values()]
  }
  async search() {
    return []
  }
}

const fills: Record<string, (c: TestCache) => Promise<unknown>> = {
  get: c => c.get("a"),
  bulkGet: c => c.bulkGet(["a"]),
  buffer: async c => {
    await c.preload()
    await c.buffer(["a"])
  },
  set: c => c.set({ id: "a" }),
  bulkSet: c => c.bulkSet([{ id: "a" }]),
  update: c => c.update({ id: "a", created: 1, loaded: 1 } as Entry & { created: number; loaded: number }),
}

describe("FeedCache notifies key subscribers", () => {
  for (const [name, fill] of Object.entries(fills)) {
    test(`when ${name} fills an entry`, async () => {
      const cache = new TestCache()
      let seen: Entry | undefined
      cache.subscribe("a", () => {
        seen = cache.getFromCache("a")
      })
      await fill(cache)
      expect(seen?.id).toBe("a")
    })
  }
})
