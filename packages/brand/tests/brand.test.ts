import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  APPROVED_PAIRINGS,
  BRAND_COLORS,
  CLEAR_SPACE,
  MARK_PATH,
  MARK_VIEWBOX,
  MIN_SIZES,
  renderIconSvg,
  renderMarkSvg,
  renderWordmarkSvg,
  USAGE_GUIDELINES,
  WORDMARK_HEIGHT,
  WORDMARK_PATH,
  WORDMARK_VIEWBOX,
  WORDMARK_WIDTH,
} from "../src/index.js"
import { SnortIcon, SnortLogo, SnortMark, SnortWordmark } from "../src/react.js"

const assetsDir = resolve(import.meta.dirname, "../assets")
const repoRoot = resolve(import.meta.dirname, "../../..")

function relativeLuminance(hex: string) {
  const [r, g, b] = [1, 3, 5]
    .map(i => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function wcagContrast(a: string, b: string) {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x)
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 10) / 10
}

describe("@snort/brand", () => {
  test("wordmark SVG uses canonical geometry and evenodd fill rule", () => {
    const svg = renderWordmarkSvg({ tone: "white" })
    expect(svg).toContain(`viewBox="${WORDMARK_VIEWBOX}"`)
    expect(svg).toContain(`width="${WORDMARK_WIDTH}" height="${WORDMARK_HEIGHT}"`)
    expect(svg).toContain('fill-rule="evenodd" clip-rule="evenodd"')
    expect(svg).toContain(`d="${WORDMARK_PATH}"`)
    expect(svg).toContain(`fill="${BRAND_COLORS.white}"`)
  })

  test("snout mark SVG uses square viewBox and extracted O counterform", () => {
    const svg = renderMarkSvg({ tone: "orange", title: "Snort Mark" })
    expect(svg).toContain(`viewBox="${MARK_VIEWBOX}"`)
    expect(svg).toContain("<title>Snort Mark</title>")
    expect(svg).toContain(`d="${MARK_PATH}"`)
    expect(svg).toContain(`fill="${BRAND_COLORS.primary}"`)
  })

  test("escapes XML special characters in SVG title", () => {
    const svg = renderWordmarkSvg({ title: 'Snort & <Nostr> "Logo"' })
    expect(svg).toContain("<title>Snort &amp; &lt;Nostr&gt; &quot;Logo&quot;</title>")
  })

  test("app icon SVG renders rounded tile with centered mark", () => {
    const dark = renderIconSvg({ theme: "dark" })
    expect(dark).toContain('viewBox="0 0 128 128"')
    expect(dark).toContain(`fill="${BRAND_COLORS.darkBg}"`)
    expect(dark).toContain(`fill="${BRAND_COLORS.white}"`)

    const light = renderIconSvg({ theme: "light" })
    expect(light).toContain('stroke="#E5E5E5"')
    expect(light).toContain(`fill="${BRAND_COLORS.black}"`)
  })

  test("static SVG files in assets/ match canonical renderers", () => {
    const expected: Record<string, string> = {
      "snort-wordmark-white.svg": renderWordmarkSvg({ tone: "white" }),
      "snort-wordmark-black.svg": renderWordmarkSvg({ tone: "black" }),
      "snort-wordmark-orange.svg": renderWordmarkSvg({ tone: "orange" }),
      "snort-wordmark-current.svg": renderWordmarkSvg({ tone: "current" }),
      "snort-mark-white.svg": renderMarkSvg({ tone: "white" }),
      "snort-mark-black.svg": renderMarkSvg({ tone: "black" }),
      "snort-mark-orange.svg": renderMarkSvg({ tone: "orange" }),
      "snort-mark-current.svg": renderMarkSvg({ tone: "current" }),
      "snort-icon-dark.svg": renderIconSvg({ theme: "dark" }),
      "snort-icon-light.svg": renderIconSvg({ theme: "light" }),
      "snort-icon-orange.svg": renderIconSvg({ theme: "orange" }),
    }

    for (const [filename, content] of Object.entries(expected)) {
      const disk = readFileSync(resolve(assetsDir, filename), "utf8")
      expect(disk).toBe(content)
    }
  })

  test("app and docs SVG copies match canonical renderers", () => {
    const copies: Record<string, string> = {
      "packages/app/public/snort/logo.svg": renderWordmarkSvg({ tone: "white" }),
      "packages/app/public/snort/mark.svg": renderMarkSvg({ tone: "white" }),
      "docs/public/snort-wordmark-white.svg": renderWordmarkSvg({ tone: "white" }),
      "docs/public/snort-wordmark-black.svg": renderWordmarkSvg({ tone: "black" }),
    }
    for (const [path, content] of Object.entries(copies)) {
      expect(readFileSync(resolve(repoRoot, path), "utf8")).toBe(content)
    }
  })

  test("visual guide embeds the canonical geometry", () => {
    const html = readFileSync(resolve(import.meta.dirname, "../guide/index.html"), "utf8")
    expect(html).toContain(`"${WORDMARK_PATH}"`)
    expect(html).toContain(`"${MARK_PATH}"`)
  })

  test("pairing contrast ratios match WCAG for their colours", () => {
    const quoted = APPROVED_PAIRINGS.map(p => ({ name: p.name, ratio: p.contrastRatio }))
    const measured = APPROVED_PAIRINGS.map(p => ({ name: p.name, ratio: wcagContrast(p.foreground, p.background) }))
    expect(quoted).toEqual(measured)
  })

  test("style guides quote the token contrast ratios", () => {
    const docs = ["../STYLE_GUIDE.md", "../guide/index.html"].map(p =>
      readFileSync(resolve(import.meta.dirname, p), "utf8"),
    )
    for (const doc of docs) {
      for (const pairing of APPROVED_PAIRINGS) {
        expect(doc).toContain(`${pairing.contrastRatio}:1`)
      }
    }
  })

  test("brand docs and UI strings contain no em or en dashes", () => {
    const files = [
      "packages/brand/README.md",
      "packages/brand/STYLE_GUIDE.md",
      "packages/brand/guide/index.html",
      "packages/brand/src/tokens.ts",
      "packages/brand/src/react.tsx",
      "packages/brand/src/svg.ts",
      "packages/brand/src/geometry.ts",
      "docs/packages/brand.md",
    ]
    const offenders = files.flatMap(file =>
      readFileSync(resolve(repoRoot, file), "utf8")
        .split("\n")
        .flatMap((line, i) => (/[\u2013\u2014]/.test(line) ? [`${file}:${i + 1}`] : [])),
    )
    expect(offenders).toEqual([])
  })

  test("package tarball leaves out the guide screenshots", () => {
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, "../package.json"), "utf8")) as {
      files: Array<string>
    }
    const screenshot = "guide/screenshots/app-desktop.png"
    expect(pkg.files.filter(f => screenshot === f || screenshot.startsWith(`${f}/`))).toEqual([])
    expect(pkg.files).toContain("guide/index.html")
  })

  test("React components return canonical SVG elements with theme-aware currentColor and a11y props", () => {
    const wordmark = SnortWordmark({ title: "Snort", className: "h-7 w-auto" })
    expect(wordmark.type).toBe("svg")
    expect(wordmark.props.viewBox).toBe(WORDMARK_VIEWBOX)
    expect(wordmark.props.role).toBe("img")
    expect(wordmark.props.className).toBe("h-7 w-auto")
    const [titleEl, pathEl] = wordmark.props.children as [
      { type: string; props: { children: string } },
      { type: string; props: { d: string; fill: string; fillRule: string } },
    ]
    expect(titleEl.type).toBe("title")
    expect(titleEl.props.children).toBe("Snort")
    expect(pathEl.props.d).toBe(WORDMARK_PATH)
    expect(pathEl.props.fill).toBe("currentColor")
    expect(pathEl.props.fillRule).toBe("evenodd")

    const decorativeMark = SnortMark({ className: "w-8 h-8" })
    expect(decorativeMark.props.viewBox).toBe(MARK_VIEWBOX)
    expect(decorativeMark.props["aria-hidden"]).toBe(true)

    const unified = SnortLogo({ variant: "mark", tone: "orange" })
    expect(unified.type).toBe(SnortMark)
    expect(unified.props.tone).toBe("orange")

    const icon = SnortIcon({ theme: "light", title: "Snort App" })
    expect(icon.props.viewBox).toBe("0 0 128 128")
    expect(icon.props.role).toBe("img")
  })

  test("style guide tokens define valid clear space, min sizes, pairings, and rules", () => {
    expect(CLEAR_SPACE.unitRatio).toBe(0.25)
    expect(CLEAR_SPACE.minimumMultiplier).toBeGreaterThanOrEqual(1)
    expect(MIN_SIZES.wordmark.heightPx).toBe(20)
    expect(MIN_SIZES.mark.sizePx).toBe(16)
    expect(APPROVED_PAIRINGS.length).toBeGreaterThanOrEqual(4)
    expect(USAGE_GUIDELINES.dos.length).toBeGreaterThan(0)
    expect(USAGE_GUIDELINES.donts.length).toBeGreaterThan(0)
  })
})
