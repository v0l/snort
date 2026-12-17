/**
 * Snort brand design tokens, color specifications, clear-space rules,
 * and logo usage guidelines.
 */

export type LogoTone = "current" | "white" | "black" | "orange"
export type IconTheme = "dark" | "light" | "orange"
export type LogoVariant = "wordmark" | "mark"

export const BRAND_COLORS = {
  /** Primary brand accent — Snort Vermilion */
  primary: "#FF3F15",
  /** Pure white wordmark/ink for dark surfaces */
  white: "#FFFFFF",
  /** Near-black ink for light surfaces */
  black: "#0F0F0F",
  /** Dark surface canvas */
  darkBg: "#000000",
  /** Elevated dark surface */
  darkSurface: "#090909",
  /** Dark neutral surface */
  darkLayer: "#171717",
  /** Light surface canvas */
  lightBg: "#FFFFFF",
  /** Elevated light surface */
  lightSurface: "#F9F9F9",
  /** Secondary highlight purple (dark mode) */
  highlightDark: "#AC88FF",
  /** Secondary highlight purple (light mode) */
  highlightLight: "#7139F1",
  /** Secondary muted ink (dark mode) */
  mutedDark: "#A7A7A7",
  /** Secondary muted ink (light mode) */
  mutedLight: "#5C6C92",
} as const

export const TONE_FILL: Record<LogoTone, string> = {
  current: "currentColor",
  white: BRAND_COLORS.white,
  black: BRAND_COLORS.black,
  orange: BRAND_COLORS.primary,
}

export const ICON_THEME_COLORS: Record<IconTheme, { background: string; foreground: string; border?: string }> = {
  dark: {
    background: BRAND_COLORS.darkBg,
    foreground: BRAND_COLORS.white,
  },
  light: {
    background: BRAND_COLORS.lightBg,
    foreground: BRAND_COLORS.black,
    border: "#E5E5E5",
  },
  orange: {
    background: BRAND_COLORS.primary,
    foreground: BRAND_COLORS.white,
  },
}

/**
 * Clear space is measured in units of `x`, where `x` equals the nostril height
 * inside the "O" snout mark (22 units on the 89-unit grid, or 0.25 * logo height).
 */
export const CLEAR_SPACE = {
  /** Base unit ratio relative to rendered logo height (22 / 89 ≈ 0.25) */
  unitRatio: 0.25,
  /** Minimum clear space on all sides (1x = 25% of logo height) */
  minimumMultiplier: 1,
  /** Recommended generous clear space (2x = 50% of logo height) */
  recommendedMultiplier: 2,
} as const

/**
 * Minimum rendered sizes to preserve nostril counterform legibility.
 */
export const MIN_SIZES = {
  wordmark: {
    /** Minimum height in CSS pixels */
    heightPx: 20,
    /** Corresponding minimum width in CSS pixels (rounded) */
    widthPx: 87,
    /** Minimum height in millimeters for print */
    heightMm: 8,
  },
  mark: {
    /** Minimum size in CSS pixels */
    sizePx: 16,
    /** Minimum size in millimeters for print */
    sizeMm: 6,
  },
  icon: {
    /** Minimum app icon size in CSS pixels */
    sizePx: 24,
  },
} as const

export interface LogoPairing {
  name: string
  tone: Exclude<LogoTone, "current">
  foreground: string
  background: string
  contrastRatio: number
  usage: string
}

export const APPROVED_PAIRINGS: ReadonlyArray<LogoPairing> = [
  {
    name: "Dark Mode Primary",
    tone: "white",
    foreground: BRAND_COLORS.white,
    background: BRAND_COLORS.darkBg,
    contrastRatio: 21,
    usage: "Default Snort web/desktop UI, dark hero sections, presentations, social headers.",
  },
  {
    name: "Light Mode Primary",
    tone: "black",
    foreground: BRAND_COLORS.black,
    background: BRAND_COLORS.lightBg,
    contrastRatio: 19.1,
    usage: "Light mode UI, documentation, print collateral, white press backgrounds.",
  },
  {
    name: "Brand Accent on Dark",
    tone: "orange",
    foreground: BRAND_COLORS.primary,
    background: BRAND_COLORS.darkBg,
    contrastRatio: 5.5,
    usage: "High-emphasis campaigns, brand callouts, and dark promotional graphics.",
  },
  {
    name: "White on Brand Vermilion",
    tone: "white",
    foreground: BRAND_COLORS.white,
    background: BRAND_COLORS.primary,
    contrastRatio: 3.8,
    usage: "App icon tiles, merch, stickers, and large display badges (large graphic elements only).",
  },
] as const

export const USAGE_GUIDELINES = {
  dos: [
    "Use the full SNORT wordmark whenever horizontal space allows (at least 87px wide / 20px tall).",
    "Use the standalone Snout Mark in compact spaces such as narrow navigation rails, mobile headers, favicons, and avatars.",
    "Preserve at least 1x clear space (25% of logo height) on all four sides.",
    "Use `currentColor` inside UI code so the logo automatically adapts between dark (#FFFFFF) and light (#0F0F0F) themes.",
    "Keep the original even-odd geometry and aspect ratio (387:89 for wordmark, 1:1 for snout mark).",
  ],
  donts: [
    "Do not stretch, squash, rotate, or skew the wordmark or snout mark.",
    "Do not separate, re-space, or re-type individual letters of the wordmark.",
    "Do not fill in, resize, or reposition the two nostril cutouts inside the 'O'.",
    "Do not apply drop shadows, outer glows, strokes, outlines, or unapproved gradients to the logo.",
    "Do not place the logo on busy photography or low-contrast backgrounds without a solid scrim.",
  ],
} as const
