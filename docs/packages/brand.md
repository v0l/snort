# @snort/brand

Canonical Snort logo assets, React components, SVG generators, brand tokens, and logo style guide.

## Installation

```bash
bun add @snort/brand
```

## Logo Lockups

The Snort identity includes:

- **Full Wordmark (`387 × 89`)**: The primary geometric `SNORT` wordmark with the snout `O`.
- **Standalone Snout Mark (`89 × 89`)**: Extracted from the `O` counterform for compact spaces (narrow rails, mobile headers, favicons, avatars).
- **App Icon Tiles (`128 × 128`)**: Rounded tiles in `dark`, `light`, and `orange` (`#FF3F15`) themes.

## React Components

```tsx
import { SnortWordmark, SnortMark, SnortIcon, SnortLogo } from "@snort/brand/react"

export function HeaderBrand() {
  return (
    <>
      <SnortWordmark className="h-7 w-auto" title="Snort" />
      <SnortMark className="w-8 h-8" title="Snort" />
      <SnortIcon theme="dark" className="w-12 h-12" title="Snort" />
      <SnortLogo variant="wordmark" tone="orange" className="h-8 w-auto" />
    </>
  )
}
```

## Framework-Agnostic SVG Rendering & Tokens

```ts
import {
  BRAND_COLORS,
  CLEAR_SPACE,
  MIN_SIZES,
  renderWordmarkSvg,
  renderMarkSvg,
  renderIconSvg,
} from "@snort/brand"

const wordmark = renderWordmarkSvg({ tone: "white", title: "Snort" })
const mark = renderMarkSvg({ tone: "black" })
const icon = renderIconSvg({ theme: "orange", size: 256 })
```

## Style Guide

The complete written style guide is maintained in [`packages/brand/STYLE_GUIDE.md`](https://github.com/v0l/snort/blob/main/packages/brand/STYLE_GUIDE.md), and an interactive visual browser guide is included at `packages/brand/guide/index.html`.
