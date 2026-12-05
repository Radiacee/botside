# Decisions

Rulings made while building Botside, one line each, oldest first.

## Task 1: scaffold and toolchain (2026-12-05)

- Scaffolded with `create-next-app@16.5.0` using the planned flags unchanged. The CLI accepts all of them; it ignores `--turbopack` because Turbopack is already the default bundler (only `--rspack` changes it).
- Versions pinned by the scaffold: `next` 16.5.0, `react` and `react-dom` 19.3.1, `eslint-config-next` 16.5.0, `eslint` ^10 (10.16.0), `tailwindcss` and `@tailwindcss/turbopack` 4.3.3, `@types/react` ^19 (19.3.3), `@types/react-dom` ^19 (19.3.0).
- Toolchain pins: `typescript` 5.9.3 exact, `@types/node` ^22 (22.20.7), `@playwright/test` 1.63.0 exact, `packageManager` pnpm@10.28.0, `engines.node` 22.x.
- Other added packages use caret ranges at their latest release: `zod` 4.6.7, `cheerio` 1.2.0, `guarded-fetch` 0.3.0, `ipaddr.js` 2.5.0 and `@vercel/functions` 3.12.1; dev: `vitest` 5.1.2, `tsx` 4.23.15, `prettier` 3.10.2 and `robots-parser` 3.1.2.
- No `postcss.config.mjs`. The 16.5 scaffold loads Tailwind through `@tailwindcss/turbopack` in `next.config.ts` (`turbopack.rules`). The bundled CSS docs reserve the PostCSS setup for webpack and Rspack builds, and adding it would run Tailwind twice.
- Fonts: `@fontsource-variable/bricolage-grotesque` 5.3.0, file `latin-wght-normal` (weights 200–800), is `--font-sans`. `@fontsource-variable/jetbrains-mono` 5.3.0, file `latin-wght-normal` (weights 100–800), is `--font-mono`. Each OFL text sits beside its font in `app/fonts/`. They override Tailwind's default font variables, so the base font, `font-sans` and `font-mono` all use them.
- `app/layout.tsx` declares its props type instead of using the generated `LayoutProps` helper. CI runs `tsc --noEmit` before any build, when `.next/types` and the gitignored `next-env.d.ts` do not exist yet.
- Removed the template's `public/*.svg` demo images, which only the template page used. Kept `app/favicon.ico` as a placeholder icon.
- `esbuild` joins `sharp` and `unrs-resolver` in `ignoredBuiltDependencies`. Its postinstall only re-checks the platform binary that pnpm already installs, and listing it keeps installs free of warnings.
- Prettier uses single quotes and otherwise its defaults. `.prettierignore` excludes `pnpm-lock.yaml` and `docs/superpowers/`, so `pnpm format` never rewrites the lockfile, the spec or the plans.
- The Content-Security-Policy header is sent only when `NODE_ENV === 'production'`, because `next dev` needs `eval` and an HMR WebSocket.
- `allowedDevOrigins` stays unset: open the dev server at `localhost`. Next 16.5 blocks the HMR socket for other origins, such as `127.0.0.1`.
- E2E tests run against `pnpm start --port 3100`; pnpm passes the flag through to `next start` as written.
- CI uses `actions/checkout@v5` and `actions/setup-node@v5`, with read-only `contents` permission, and gets pnpm from Corepack at the `packageManager` version (`pnpm/action-setup@v4` runs on the deprecated Node.js 20 runtime). `corepack enable` runs after `setup-node`, so it uses Node 22's bundled Corepack rather than the runner image's default Node. `setup-node` sets `package-manager-cache: false`: since v5 it caches dependencies on its own when `package.json` has a `packageManager` field, which needs pnpm before `setup-node` runs. So CI does not cache the pnpm store.
- Vitest resolves the `@/` alias with Vite 8's native `resolve.tsconfigPaths: true`, not the `vite-tsconfig-paths` plugin, which Vite reports as redundant on every run.
- Next.js telemetry is off for every Next command run from this repo. `next.config.ts` sets `process.env.NEXT_TELEMETRY_DISABLED ??= '1'`: `next build` and `next dev` load the config before they create their telemetry client, and `next start` creates none. CI also sets the variable workflow-wide. `NEXT_TELEMETRY_DEBUG=1` cannot confirm the opt-out, because Next prints debug events before it checks the opt-out; with the opt-out it sends none.
- `undici` ^7.30.1 is a direct dependency because `serverExternalPackages` lists it, and pnpm lets the app import only packages that `package.json` declares. It resolves to 7.30.5, the copy `cheerio` also uses; `guarded-fetch` keeps its own exact 7.30.1.
- `pnpm-workspace.yaml` accepts `eslint` 10 as the peer of `eslint-plugin-import`, `eslint-plugin-jsx-a11y` and `eslint-plugin-react`. `eslint-config-next` 16.5.0 brings in these plugins, whose peer ranges stop at ESLint 9, and `pnpm lint` runs them under ESLint 10.16 without errors. It also accepts the deprecated `whatwg-encoding` 3.1.1 that `cheerio` 1.2.0 pulls in through `encoding-sniffer`, so `pnpm install` prints no warnings.
