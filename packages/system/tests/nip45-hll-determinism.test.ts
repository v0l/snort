import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"

test("nip45 hll accuracy tests use seeded keys, never unseeded randomness", () => {
  const src = readFileSync(new URL("./nip45-hll.test.ts", import.meta.url), "utf8")
  expect(src).not.toMatch(/getRandomValues|Math\.random|randomBytes|generateSecretKey/)
})
