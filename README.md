# Alanzalon POS

Point-of-sale web app (cashier, barista/kitchen display, customer display, inventory, admin, reports). Being developed for Saudi coffee shops. Created by Alanzalon Enterprise.

> **Status:** prototype. The POS still stores its working data **only in this browser** (localStorage key `alanzalon-pos-v2`). Clearing browser data, private mode, or another device means that data is unavailable. Lovable Cloud is connected with a database foundation, but checkout, products and shifts are **not yet synchronized** to it. There is no app sign-in screen yet. The admin PIN remains a convenience gate, not security. SAR, configurable VAT and Arabic/RTL are available. No ZATCA compliance is implemented.

## Stack
TanStack Start v1 (React 19), Vite, Tailwind CSS v4, shadcn/Radix UI, TypeScript, Vitest.

## Prerequisites
- [Bun](https://bun.sh) 1.x (lockfile is `bun.lock`), or Node.js 20+ with npm.

## Setup
```sh
git clone <your-repository-url>
cd <repository-folder>
bun install
cp .env.example .env   # optional
```

## Scripts
| Command | Purpose |
| --- | --- |
| `bun run dev` | Start dev server |
| `bun run test` | Run unit tests |
| `bun run lint` | Lint |
| `bun run build` | Production build |
| `bun run preview` | Preview the production build |

## Environment variables
| Name | Required | Description |
| --- | --- | --- |
| `VITE_POS_API_URL` | No | Base URL of a POS REST server (`GET /api/products`, `POST /api/orders`, `PATCH /api/orders/:id`). Empty = demo data in browser. Visible in browser code — never put secrets here. |

## Project layout
- `src/routes/` — pages: `/` cashier, `/orders` kitchen display, `/display` customer display, `/inventory`.
- `src/lib/pos-store.ts` — shared state, totals, checkout, persistence.
- `src/lib/pos-api.ts` — optional backend calls.
- `src/components/pos/` — top bar, checkout, admin and reports panels.

## Standalone build (no Lovable packages)
`vite.standalone.config.ts` builds the app for a plain Node.js server, without `@lovable.dev/vite-tanstack-config`. The default `vite.config.ts` is kept for the Lovable preview.

| Command | Purpose |
| --- | --- |
| `bun run dev:node` | Dev server using the standalone config |
| `bun run build:node` | Production build to `.output/` (Nitro `node-server` preset) |
| `bun run start` | Run the build: `node .output/server/index.mjs` (port 3000, override with `PORT`) |

npm works too: `npm install && npm test && npm run build:node && npm start` (npm ignores `bun.lock`, so versions may differ).

Verified in the Lovable sandbox (Bun): tests pass, `build:node` succeeds, and the built server returns HTTP 200 for `/`, `/orders`, `/display`, `/inventory`.
**Not yet verified:** `dev:node`, npm install/build, a clean clone on your machine, checkout in a real browser on the standalone build, and any hosting/deploy target.

## Deployment
The build uses `@lovable.dev/vite-tanstack-config` (public npm package), which targets Cloudflare Workers by default. Running and deploying outside Lovable has not been verified yet; that is the next portability step.

## Database foundation (Phase 1)
Lovable Cloud now contains businesses, protected business membership/roles, POS settings, products, orders, shifts and cash drawer movements. Every table has row-level security. No anonymous access is granted. The current frontend PIN does not authorize database access.

Orders keep immutable-at-sale item/modifier/note and payment snapshots as JSON, including historical currency, split payments and unpaid status. Related shifts must belong to the same business. Baristas can update preparation status only, not financial fields. This is a storage foundation, not server-side checkout validation or inventory synchronization.

The database is intentionally empty: no real browser sales were imported and no demo business was assigned to an invented owner. The next phase needs an authenticated business owner, sign-in/business setup, and a reviewed import of that owner's existing browser records before switching the shared POS store to online persistence. Do not clear `alanzalon-pos-v2` or assume these records are backed up.

### Portability and backups
- The complete applied SQL is versioned in `drizzle/migrations/`; retain it with the generated migration journal. Do not manually edit managed migration history.
- Cloud enabling added generated clients, public environment configuration, authentication middleware and dependencies. Online operation will require compatible authentication, database access and hosting outside Lovable. These SQL files reference `auth.uid()` and the `authenticated`, `anon`, and `service_role` roles; they do **not** work unchanged on a bare PostgreSQL server without those equivalents.
- `.env` contains generated public connection configuration, not private credentials. Keep secrets out of browser environment variables. Do not replace the committed Cloud configuration when running the connected app.
- For Cloud database export, use **More → Database → Manage → Settings → Export data**. Browser-local records are not included in that export until imported.
- Verify restore procedures and a clean standalone deployment before claiming operational independence. Cloud hosting/compute can have ongoing costs separate from development credits; no paid plan or publishing was requested here.
