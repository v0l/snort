# @snort/brand

Canonical Snort logo assets, React components, SVG generators, brand tokens, and interactive logo style guide.

## Contents

- **Style Guide**: [`STYLE_GUIDE.md`](./STYLE_GUIDE.md)
- **Interactive Visual Guide**: [`guide/index.html`](./guide/index.html) (self-contained, opens directly in any browser)
- **Static SVG Assets**: [`assets/`](./assets/) (wordmark, standalone snout mark, and app icon tiles)
- **TypeScript / React Package**: `@snort/brand` and `@snort/brand/react`

## Usage

### React Components

```tsx
import { SnortWordmark, SnortMark, SnortIcon, SnortLogo } from "@snort/brand/react"

// Inherits text color (white in dark mode, #0f0f0f in light mode)
<SnortWordmark className="h-7 w-auto" title="Snort" />

// Compact circular snout mark for narrow rails, mobile headers, avatars
<SnortMark className="w-8 h-8" title="Snort" />

// Explicit tone presets: "current" | "white" | "black" | "orange"
<SnortLogo variant="wordmark" tone="orange" className="h-8 w-auto" />

// App icon tile: "dark" | "light" | "orange"
<SnortIcon theme="dark" className="w-12 h-12" title="Snort" />
```

### Framework-Agnostic SVG Generation & Tokens

```ts
import {
  BRAND_COLORS,
  CLEAR_SPACE,
  MIN_SIZES,
  renderWordmarkSvg,
  renderMarkSvg,
  renderIconSvg,
} from "@snort/brand"

const svg = renderWordmarkSvg({ tone: "white", title: "Snort" })
const icon = renderIconSvg({ theme: "orange", size: 256 })
```

### Static SVG Assets

Import directly via package exports:

```ts
import wordmarkWhite from "@snort/brand/assets/snort-wordmark-white.svg"
import markBlack from "@snort/brand/assets/snort-mark-black.svg"
import iconDark from "@snort/brand/assets/snort-icon-dark.svg"
```

## Build & Test

```bash
bun --cwd=packages/brand run build
bun test packages/brand/tests/brand.test.ts
```
