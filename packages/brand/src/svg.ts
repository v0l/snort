import {
  ICON_CORNER_RADIUS,
  ICON_MARK_OFFSET,
  ICON_MARK_SCALE,
  ICON_SIZE,
  ICON_VIEWBOX,
  MARK_PATH,
  MARK_SIZE,
  MARK_VIEWBOX,
  WORDMARK_HEIGHT,
  WORDMARK_PATH,
  WORDMARK_VIEWBOX,
  WORDMARK_WIDTH,
} from "./geometry.js"
import { ICON_THEME_COLORS, type IconTheme, type LogoTone, TONE_FILL } from "./tokens.js"

export interface RenderLogoSvgOptions {
  /** Color tone preset. Defaults to `"white"` for standalone files. */
  tone?: LogoTone
  /** Explicit CSS/SVG fill override. Takes precedence over `tone`. */
  fill?: string
  /** Rendered width attribute. Defaults to canonical pixel width. */
  width?: number | string
  /** Rendered height attribute. Defaults to canonical pixel height. */
  height?: number | string
  /** Optional accessible `<title>` element embedded in the SVG. */
  title?: string
}

export interface RenderIconSvgOptions {
  /** App icon background/foreground theme. Defaults to `"dark"`. */
  theme?: IconTheme
  /** Rendered square size attribute. Defaults to `128`. */
  size?: number | string
  /** Corner radius on the 128x128 coordinate grid (`0` for sharp square, `64` for circle). Defaults to `28`. */
  radius?: number
  /** Optional accessible `<title>` element embedded in the SVG. */
  title?: string
}

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
}

/**
 * Generates a standalone canonical SVG string for the full SNORT wordmark.
 */
export function renderWordmarkSvg(options: RenderLogoSvgOptions = {}): string {
  const fill = options.fill ?? TONE_FILL[options.tone ?? "white"]
  const width = options.width ?? WORDMARK_WIDTH
  const height = options.height ?? WORDMARK_HEIGHT
  const titleTag = options.title ? `\n<title>${escapeXml(options.title)}</title>` : ""

  return `<svg width="${width}" height="${height}" viewBox="${WORDMARK_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg">${titleTag}
<path fill-rule="evenodd" clip-rule="evenodd" d="${WORDMARK_PATH}" fill="${escapeXml(fill)}"/>
</svg>
`
}

/**
 * Generates a standalone canonical SVG string for the square Snort snout mark.
 */
export function renderMarkSvg(options: RenderLogoSvgOptions = {}): string {
  const fill = options.fill ?? TONE_FILL[options.tone ?? "white"]
  const width = options.width ?? MARK_SIZE
  const height = options.height ?? MARK_SIZE
  const titleTag = options.title ? `\n<title>${escapeXml(options.title)}</title>` : ""

  return `<svg width="${width}" height="${height}" viewBox="${MARK_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg">${titleTag}
<path fill-rule="evenodd" clip-rule="evenodd" d="${MARK_PATH}" fill="${escapeXml(fill)}"/>
</svg>
`
}

/**
 * Generates a standalone square app icon SVG with the snout mark centered inside a tile.
 */
export function renderIconSvg(options: RenderIconSvgOptions = {}): string {
  const theme = options.theme ?? "dark"
  const palette = ICON_THEME_COLORS[theme]
  const size = options.size ?? ICON_SIZE
  const radius = options.radius ?? ICON_CORNER_RADIUS
  const titleTag = options.title ? `\n<title>${escapeXml(options.title)}</title>` : ""
  const borderAttr = palette.border ? ` stroke="${palette.border}" stroke-width="2"` : ""
  const rectGeom = palette.border
    ? `x="1" y="1" width="${ICON_SIZE - 2}" height="${ICON_SIZE - 2}" rx="${Math.max(0, radius - 1)}"`
    : `width="${ICON_SIZE}" height="${ICON_SIZE}" rx="${radius}"`

  const scale = Number(ICON_MARK_SCALE.toFixed(6))
  const offset = ICON_MARK_OFFSET

  return `<svg width="${size}" height="${size}" viewBox="${ICON_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg">${titleTag}
<rect ${rectGeom} fill="${palette.background}"${borderAttr}/>
<g transform="translate(${offset} ${offset}) scale(${scale})">
<path fill-rule="evenodd" clip-rule="evenodd" d="${MARK_PATH}" fill="${palette.foreground}"/>
</g>
</svg>
`
}
