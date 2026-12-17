# Snort Logo Style Guide

This guide defines the official Snort brand marks, color pairings, clear space, minimum sizes, and usage rules across web, desktop, mobile, documentation, and partner materials.

---

## 1. Logo Anatomy

The Snort identity consists of two primary lockups built from the same geometric vector system:

### Full Wordmark (`SNORT`)

- **Dimensions / Grid**: `387 × 89` (`viewBox="0 0 387 89"`, aspect ratio `4.35:1`)
- **Geometry**: Bold geometric uppercase letterforms (`S N O R T`) rendered as a single compound path with `fill-rule="evenodd"`.
- **Signature Detail**: The `O` forms a circular snout counterform with two vertical-oval nostrils (`21.5 × 22` units each), giving the wordmark its unmistakable Snort character.
- **When to use**: Primary brand header, expanded desktop navigation, onboarding/auth screens, documentation, press kits, and marketing materials wherever width permits (`≥ 87px` wide).

### Standalone Snout Mark (`O`)

- **Dimensions / Grid**: `89 × 89` (`viewBox="0 0 89 89"`, aspect ratio `1:1`)
- **Geometry**: Extracted directly from the wordmark's `O` and optically centered on a square grid.
- **When to use**: Compact spaces where the full wordmark would fall below minimum size — narrow navigation rails, mobile headers, favicons, avatars, badges, and square app icons.

### App Icon Tiles

- **Dimensions / Grid**: `128 × 128` (`viewBox="0 0 128 128"`, corner radius `28px`)
- **Geometry**: The Snout Mark scaled to `80 × 80` (`62.5%` of tile width) and centered with `24px` optical padding on all four sides.
- **Themes**: Dark (`#FFFFFF` on `#000000`), Light (`#0F0F0F` on `#FFFFFF`), and Brand Vermilion (`#FFFFFF` on `#FF3F15`).

---

## 2. Color System & Approved Pairings

### Brand Palette

| Token | Name | Hex | Role |
| --- | --- | --- | --- |
| `BRAND_COLORS.primary` | Snort Vermilion | `#FF3F15` | Primary brand accent, CTAs, campaign badges |
| `BRAND_COLORS.white` | Pure White | `#FFFFFF` | Primary dark-mode logo & text |
| `BRAND_COLORS.black` | Carbon Ink | `#0F0F0F` | Primary light-mode logo & text |
| `BRAND_COLORS.darkBg` | True Black | `#000000` | Primary dark-mode canvas |
| `BRAND_COLORS.darkSurface` | Obsidian | `#090909` | Secondary dark surface |
| `BRAND_COLORS.darkLayer` | Neutral 900 | `#171717` | Elevated dark UI cards |
| `BRAND_COLORS.lightBg` | Pure White | `#FFFFFF` | Primary light-mode canvas |
| `BRAND_COLORS.lightSurface` | Alabaster | `#F9F9F9` | Secondary light surface |
| `BRAND_COLORS.highlightDark` | Accent Violet (Dark) | `#AC88FF` | Interactive highlight (UI only, not logo fill) |
| `BRAND_COLORS.highlightLight` | Accent Violet (Light) | `#7139F1` | Interactive highlight (UI only, not logo fill) |

### Approved Logo Color Pairings

| Pairing | Logo Fill | Background | Contrast | Recommended Use |
| --- | --- | --- | --- | --- |
| **Dark Mode Primary** | `#FFFFFF` | `#000000` / `#090909` / `#171717` | `21:1` | Default app UI, dark headers, slides |
| **Light Mode Primary** | `#0F0F0F` | `#FFFFFF` / `#F9F9F9` | `19.1:1` | Light mode UI, docs, print, press |
| **Brand Accent on Dark** | `#FF3F15` | `#000000` / `#090909` | `5.5:1` | Brand callouts, dark promotional graphics |
| **White on Brand Vermilion** | `#FFFFFF` | `#FF3F15` | `3.8:1` | App icon tiles, stickers, large display lockups |

> **UI Recommendation**: Inside web and app code, use the `currentColor` variant (`tone="current"` in `@snort/brand/react` or `assets/snort-wordmark-current.svg`) so the logo inherits `--font-color` (`#FFFFFF` in dark mode, `#0F0F0F` in light mode) automatically.

---

## 3. Clear Space & Minimum Size

### Clear Space Unit (`x`)

Clear space is defined by **`x`**, equal to the **height of one snout nostril** (`22` units on the `89`-unit grid, or **`25%` of the rendered logo height**).

- **Minimum clear space**: **`1x`** (`0.25 × height`) on all four sides. No text, icons, borders, or container edges may enter this zone.
- **Recommended clear space**: **`2x`** (`0.50 × height`) in hero headers, auth cards, and standalone lockups.

```text
          ┌─────────────────── 1x ───────────────────┐
          │                                          │
     ┌────┼──────────────────────────────────────────┼────┐
     │ 1x │        [  S  N  O  R  T  ]               │ 1x │
     └────┼──────────────────────────────────────────┼────┘
          │                                          │
          └─────────────────── 1x ───────────────────┘
                     x = nostril height (0.25 H)
```

### Minimum Sizes

To keep the two nostril cutouts crisp and legible without closing up at small pixel densities:

| Asset | Digital Minimum | Print Minimum |
| --- | --- | --- |
| **Full Wordmark** | `20px` height (`87px` width) | `8mm` height |
| **Standalone Snout Mark** | `16px × 16px` | `6mm × 6mm` |
| **App Icon Tile** | `24px × 24px` | `10mm × 10mm` |

---

## 4. Responsive Application Rules

In the Snort web and desktop client:

- **Wide desktop sidebar (`≥ 1280px` / `xl`)**: Display the **Full Wordmark** (`28px` height, `tone="current"`).
- **Compact rail (`768px–1279px` / narrow Deck rail)**: Switch to the **Standalone Snout Mark** (`32px × 32px`, `tone="current"`).
- **Mobile top header (`< 768px`)**: Display the **Standalone Snout Mark** (`32px × 32px`, `tone="current"`).
- **Onboarding (Sign In / Sign Up cards)**: Display the centered **Full Wordmark** (`32px` height, `tone="current"`).

---

## 5. Usage Do's & Don'ts

### Do

- Keep original aspect ratios (`387:89` for the wordmark, `1:1` for the snout mark).
- Use canonical SVG files from `packages/brand/assets/` or components from `@snort/brand/react`.
- Maintain at least `1x` clear space on every side.
- Ensure high contrast between the logo and its background.
- Switch to the Snout Mark rather than shrinking the wordmark below `20px` tall.

### Don't

- **Do not stretch, compress, rotate, or skew** the logo.
- **Do not recreate or re-space** the letters with a standard font.
- **Do not alter, fill in, or remove** the nostril counterforms inside the `O`.
- **Do not apply drop shadows, outlines/strokes, bevels, or unapproved gradients** to the mark.
- **Do not place the logo on busy photography or low-contrast colors** (e.g., Vermilion `#FF3F15` on light gray or purple) without an approved solid scrim.

---

## 6. Typography & Supporting Identity

- **Primary UI Typeface**: `Inter` (weights `400` Regular, `500` Medium, `600` SemiBold, `700` Bold).
- **Monospace Typeface**: `Menlo`, `Monaco`, `Consolas`, `Courier New`, `monospace` (for `npub`, `nevent`, Lightning invoices, and code).
- **Capitalization in copy**: Write **Snort** in prose and UI copy; reserve all-caps **SNORT** for the official geometric wordmark.

---

## 7. Asset Inventory

All canonical SVGs live in [`assets/`](./assets/):

| File | Variant | Dimensions | Fill / Background |
| --- | --- | --- | --- |
| `snort-wordmark-white.svg` | Wordmark | `387 × 89` | `#FFFFFF` on transparent |
| `snort-wordmark-black.svg` | Wordmark | `387 × 89` | `#0F0F0F` on transparent |
| `snort-wordmark-orange.svg` | Wordmark | `387 × 89` | `#FF3F15` on transparent |
| `snort-wordmark-current.svg` | Wordmark | `387 × 89` | `currentColor` on transparent |
| `snort-mark-white.svg` | Snout Mark | `89 × 89` | `#FFFFFF` on transparent |
| `snort-mark-black.svg` | Snout Mark | `89 × 89` | `#0F0F0F` on transparent |
| `snort-mark-orange.svg` | Snout Mark | `89 × 89` | `#FF3F15` on transparent |
| `snort-mark-current.svg` | Snout Mark | `89 × 89` | `currentColor` on transparent |
| `snort-icon-dark.svg` | App Icon | `128 × 128` | `#FFFFFF` on `#000000` tile |
| `snort-icon-light.svg` | App Icon | `128 × 128` | `#0F0F0F` on `#FFFFFF` tile |
| `snort-icon-orange.svg` | App Icon | `128 × 128` | `#FFFFFF` on `#FF3F15` tile |

For an interactive visual showcase with clear-space overlays, live size checks, and one-click SVG downloads, open [`guide/index.html`](./guide/index.html) in any browser.
