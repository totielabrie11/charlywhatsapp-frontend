# CharlyWhatsapp — Frontend

React 19 + Vite 7 + Tailwind CSS v4 + shadcn/ui. Fully standalone: no
reference to the original pnpm workspace.

## Setup

```bash
pnpm install
cp .env.example .env   # fill in VITE_CLERK_PUBLISHABLE_KEY at minimum
pnpm dev
```

The dev server runs on `http://localhost:5173` by default (configurable via
`PORT`). API calls (`/api/...`) and the Socket.IO connection are proxied to
the backend dev server — see `VITE_API_PROXY_TARGET` in `.env.example`
(defaults to `http://localhost:5000`, i.e. the standalone backend's default
port). Run the backend alongside this for full functionality.

## Build

```bash
pnpm build     # outputs to dist/
pnpm serve     # preview the production build
```

## Structure

```
src/                        Application source (routes, components, hooks — unchanged from the original)
packages/api-client-react/  Vendored copy of the generated API client (was @workspace/api-client-react
                             in the monorepo). Kept as a local file: dependency so imports
                             ("@workspace/api-client-react") didn't need to change anywhere.
public/                     Static assets (favicons, manifest.json, logo)
attached_assets/            Empty placeholder for the @assets alias (unused by current code,
                             kept for forward-compatibility with the original alias setup)
components.json             shadcn/ui config (unchanged)
vite.config.ts              Standalone Vite config (see notes below)
```

## Notes on what changed vs. the monorepo version

- `PORT` / `BASE_PATH` env vars are now **optional** (default to `5173` and
  `/`) instead of throwing if unset — the monorepo required them because a
  parent process always injected them.
- Removed the three `@replit/vite-plugin-*` dev plugins (cartographer, dev
  banner, runtime-error-modal). They only activated on Replit
  (`REPL_ID` env var) or added Replit-only affordances, so they're not
  needed here and would add dead weight. If you want the same in-browser
  runtime-error overlay, `pnpm add -D @replit/vite-plugin-runtime-error-modal`
  and re-add it to `plugins` in `vite.config.ts` — everything else is
  unaffected.
- Added a Vite dev-server proxy for `/api` → `VITE_API_PROXY_TARGET` so the
  app's existing same-origin `fetch(`${BASE}/api...`)` and
  `socket.io-client` calls work in local dev without a separate reverse
  proxy. In production, continue to serve this build behind the same
  domain/reverse proxy as the backend (as before), or point a proxy at
  `/api`.
- `@workspace/api-client-react` is vendored locally (see above) instead of
  being a sibling workspace package.

## Tailwind CSS v4 — verified working

`src/index.css` is unchanged from the original and uses the same v4 syntax
(`@import 'tailwindcss'`, `@theme inline`, `@custom-variant dark`,
`tw-animate-css`, `@clerk/themes/shadcn.css`, `@plugin "@tailwindcss/typography"`).
No `tailwind.config.js` is needed (v4 is CSS-first) and no `@source` directive
was needed either — v4's automatic content detection picks up every file
under this project root.

This was verified end-to-end: `pnpm build` was run and the generated
`dist/assets/*.css` was inspected directly to confirm utilities are actually
emitted, including `.flex`, `.grid`, `.hidden`, `.text-sm`, `.text-lg`,
`.font-bold`, `.rounded-lg`, `.rounded-xl`, `.px-6`, `.py-3`, `.mt-4`,
`.mb-6`, `.gap-4`, `.items-center`, `.justify-between`, `.bg-primary`,
`.bg-background`, `.text-foreground`, `.border`, and `.border-border` — all
present. CSS custom properties (`--primary`, `--sidebar`, etc.), the Clerk
shadcn theme import, and `tw-animate-css` utilities were also confirmed
present in the built CSS.
