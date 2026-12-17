# AGENTS.md - Snort Codebase Guidelines

## Project

Nostr UI client. TypeScript, React 19, Vite, Bun workspaces monorepo.

**Always use `bun`** — never npm/yarn/pnpm/node. Bun auto-loads `.env` files (no dotenv).

## Packages

| Package | Purpose | Build |
|---------|---------|-------|
| `shared` | Utilities (`@snort/shared`) | `tsc` |
| `brand` | Brand logos, React components & style guide (`@snort/brand`) | `tsc` |
| `system` | Core Nostr library (`@snort/system`) | `tsc` |
| `system-react` | React hooks for system (`@snort/system-react`) | `tsc` + copy CSS |
| `system-wasm` | WASM crypto (`@snort/system-wasm`) | `wasm-pack` (not tsc!) |
| `system-svelte` | Svelte bindings (`@snort/system-svelte`) | `tsc` |
| `wallet` | Wallet integration (`@snort/wallet`) | `tsc` |
| `worker-relay` | Service worker relay (`@snort/worker-relay`) | `tsc` + esbuild bundle |
| `bot` | Bot framework (`@snort/bot`) | `tsc` |
| `app` | Main React web app (`@snort/app`) | Vite |

### Build order (matters — dependencies must build first)

```
shared → brand → system → system-react → wallet → worker-relay → app
```

`system-wasm`, `system-svelte`, and `bot` are not in the root build chain.

## Commands

```bash
bun install                    # Install all workspace deps
bun run build                  # Build all packages in correct order
bun run start                  # Build then start Vite dev server (app)
bun run pre:commit             # Extract/compile i18n + biome lint --write
bunx --bun biome lint --write  # Lint and auto-fix only
bun test                       # Run all tests
bun test packages/system/tests/nip10.test.ts  # Single test file
bun test --test-name-pattern="parseThread"     # Tests by name pattern
```

### Per-package build

```bash
bun --cwd=packages/system run build
bun --cwd=packages/app run build
```

### App dev server with alternate config

```bash
NODE_CONFIG_ENV=iris bun run start   # Uses config/iris.json instead of default.json
```

Configs live in `packages/app/config/` (default, iris, nostr, phoenix, soloco, meku). Selected via `NODE_CONFIG_ENV`.

## CI pipeline order (`.github/workflows/ci.yml`)

`bun run build` → `bun test` → `bun --cwd=packages/app run typecheck` → `bunx --bun biome lint` (no `--write` in CI)

## Testing

Uses `bun:test` (not jest/vitest). Most tests in `packages/system/tests/`. A few in `packages/app/tests/` and `packages/shared/src/`.

```bash
bun test                                        # All tests
bun test packages/system/tests/nip10.test.ts     # Single file
cd packages/system && bun test                   # Package-scoped
```

`packages/system/tests/ssr-hydration-relay.test.ts` talks to public relays and only runs with `LIVE_RELAYS=1`.

Tests use `tsconfig` with `"exclude": ["**/*.test.ts"]` — tests are not compiled by `tsc` build.

### End-to-end tests

Playwright suite in `packages/app/e2e/*.e2e.ts`, run against `vite preview` of the built app (`bun run build` first).
Every relay WebSocket is served by an in-memory relay (`e2e/support/relay.ts`) seeded with signed fixture events
(`e2e/support/world.ts`); HTTP APIs, Blossom, LNURL, the AI endpoint and an NWC wallet are mocked in `e2e/support/`.
Assert on what the app publishes with `expectPublished(relay, ...)`.

```bash
bun --cwd=packages/app run test:e2e            # all specs
bun --cwd=packages/app run test:e2e -g "media" # by name
bun --cwd=packages/app run test:e2e:coverage   # V8 coverage report in packages/app/coverage-e2e
E2E_RELAY_LOG=1 bunx playwright test ...        # log relay traffic
```

## Formatting & Linting

**Biome** (not ESLint/Prettier). Config in `biome.json` at root.

Key settings that differ from defaults:
- Line width: 120
- **Double quotes** for JS/TS (not single — `quoteStyle: "double"`)
- Semicolons: as needed (omit when optional)
- Trailing commas: all
- Arrow parens: as needed
- `useExhaustiveDependencies` rule is **off**
- Imports auto-organized by Biome (`assist.actions.source.organizeImports: "on"`)

## App architecture

- **Path alias**: `@/*` → `./src/*` (in `packages/app`)
- **Config**: `config` npm package, baked into build via `define: { CONFIG: ... }` in Vite
- **Build output**: `packages/app/build/` (not `dist/`)
- **Tailwind CSS v4** via `@tailwindcss/vite` plugin
- **PWA**: `vite-plugin-pwa` with injectManifest strategy, service worker at `src/service-worker.ts`
- **i18n**: react-intl. Extract: `bun --cwd=packages/app run intl-extract`. Compile: `bun --cwd=packages/app run intl-compile`. Source strings → `src/lang.json` → compiled to `src/translations/en.json`

## Nostr patterns

- Event kinds: `packages/system/src/event-kind.ts`
- NIP implementations: `packages/system/src/impl/nip*.ts`
- `EventBuilder` for constructing events
- `NostrLink` for referencing events/profiles
- Tags are arrays: `["e", "eventId", "relay", "marker"]`

## Other directories

- `src-tauri/` — Tauri desktop app (Rust backend), at repo root
- `functions/` — Cloudflare Workers middleware
- `docs/` — VitePress documentation site. Per-package docs in `docs/packages/`. Run with `bun run docs:dev`, build with `bun run docs:build`
- `packages/system-wasm/` — Requires `wasm-pack` to build (Rust → WASM)
