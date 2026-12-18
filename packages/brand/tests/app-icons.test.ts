import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const root = resolve(import.meta.dirname, "../../..")
const publicDir = resolve(root, "packages/app/public/snort")

function pngSize(path: string) {
  const data = readFileSync(path)
  expect(data.subarray(1, 4).toString()).toBe("PNG")
  return `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`
}

describe("app icon PNGs", () => {
  test("manifest icons exist at their declared sizes and are the snort icons", () => {
    const manifest = JSON.parse(readFileSync(resolve(publicDir, "manifest.json"), "utf8"))
    expect(manifest.icons.length).toBeGreaterThan(0)
    for (const icon of manifest.icons) {
      expect(icon.src).toMatch(/^snort-icon-\d+\.png$/)
      expect(pngSize(resolve(publicDir, icon.src))).toBe(icon.sizes)
    }
  })

  test("favicon and apple touch icon have their linked sizes", () => {
    expect(pngSize(resolve(publicDir, "favicon.png"))).toBe("32x32")
    expect(pngSize(resolve(publicDir, "img/apple-touch-icon.png"))).toBe("128x128")
  })

  test("legacy nostrich paths serve the new icons", () => {
    for (const size of [256, 512]) {
      const legacy = readFileSync(resolve(publicDir, `nostrich_${size}.png`))
      const current = readFileSync(resolve(publicDir, `snort-icon-${size}.png`))
      expect(legacy.equals(current)).toBe(true)
    }
  })

  test("ssr default image and zapstore listing point at snort icons", () => {
    const ssr = JSON.parse(readFileSync(resolve(root, "ssr.json"), "utf8"))
    expect(ssr.default_image).toBe("/snort-icon-512.png")
    const zapstore = readFileSync(resolve(root, "zapstore.yaml"), "utf8")
    expect(zapstore).toContain("icon: https://snort.social/snort-icon-256.png")
    expect(zapstore).toContain("https://snort.social/snort-icon-512.png")
    expect(zapstore).not.toContain("nostrich")
  })
})
