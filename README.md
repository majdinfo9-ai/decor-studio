# Decor Studio

A web app for designing a room in 3D and letting the customer pick the finishes.

- **Designers** draw the room (a quick rectangle or any shape), add doors and windows, place cabinets, panels and furniture, and choose which materials and colors the customer may pick for each part.
- **Customers** open the project with a 6-character code (no account needed), tap any part of the 3D room, choose a material and then a color, watch the price update (SAR, VAT shown separately), and approve the design with their typed name. Approved designs are locked and get a printable summary.
- **Admins** manage the material catalog, users, VAT and company details, and can reopen an approved project.
- An optional **AI assistant** (Claude) helps designers build rooms from instructions or photos, and helps customers compare and choose options. It works only through validated scene actions, and every change it makes can be undone with one tap.

Everything runs on one Cloudflare Worker: the API (Hono), the static frontend, a D1 database and an R2 bucket for files.

## Stack

| Layer | Choice |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS v4, react-router |
| 3D | three.js via React Three Fiber + drei |
| State | Zustand (editor store with undo/redo) |
| Backend | Hono on Cloudflare Workers (serves the API and the built frontend) |
| Data | Cloudflare D1 (SQLite, SQL migrations), R2 (textures, photos, logos, GLB models) |
| AI | Anthropic Claude API, called only from the Worker (`ANTHROPIC_API_KEY` secret) |
| Validation / tests | Zod (shared between client and server), Vitest |

```
shared/      domain types, Zod schemas, geometry, pricing, scene actions, seed data (+ tests)
worker/src/  Hono app: auth, admin, projects, public (customer), files, AI routes
web/src/     React app: home, customer view, summary, login, admin, editor, three/ (3D)
migrations/  D1 SQL migrations
scripts/     seed generator (writes seed/seed.sql)
```

## Run locally

Requires Node 20+.

```bash
npm install
npm run setup:local        # create the local D1 database, apply migrations, seed demo data
npm run dev                # Worker API on :8787 + Vite on :5173 (proxying /api)
```

Open http://localhost:5173. To try the production build locally (Worker serving `dist/`): `npm run preview` → http://localhost:8787.

AI: with no key the app uses **Cloudflare Workers AI** (free daily allowance, no key; set by the `ai` binding in `wrangler.jsonc`, model in `WORKERS_AI_MODEL`). That binding runs on Cloudflare even in local dev, so run `npx wrangler login` first. To use Claude instead, set the `ANTHROPIC_API_KEY` secret (locally: a git-ignored `.dev.vars` file). Photo assist needs Claude.

### Demo logins (seed)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@decorstudio.test` | `DecorAdmin#2026` |
| Designer | `designer@decorstudio.test` | `DecorDesign#2026` |

Customer demo code: **`DEMO01`** (a furnished kitchen, status "shared").

Set `SEED_ADMIN_PASSWORD` / `SEED_DESIGNER_PASSWORD` before `npm run seed:gen` to seed different passwords. Change the demo passwords after deploying (Admin → Users: create a new admin, then delete the demo users).

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Local Worker + Vite dev server |
| `npm test` | Vitest (pricing, geometry, selection validation, scene actions, codes) |
| `npm run typecheck` | Strict TypeScript for web, worker and node configs |
| `npm run build` | Build the frontend into `dist/` |
| `npm run db:migrate:local` / `db:migrate:remote` | Apply D1 migrations |
| `npm run db:seed:local` / `db:seed:remote` | Generate and load seed data (idempotent `INSERT OR IGNORE`) |
| `npm run deploy` | Typecheck, test, build, `wrangler deploy` |

## Deploy to Cloudflare

```bash
npx wrangler login                              # or set CLOUDFLARE_API_TOKEN
npx wrangler d1 create decor-studio             # copy the database_id into wrangler.jsonc
npx wrangler r2 bucket create decor-studio-files  # optional; then uncomment r2_buckets in wrangler.jsonc
npm run db:migrate:remote
npm run db:seed:remote
npx wrangler secret put ANTHROPIC_API_KEY       # optional: without it the AI panel shows "AI not configured."
npm run deploy
```

Settings in `wrangler.jsonc` → `vars`: `AI_MODEL` (default `claude-sonnet-5-5`), `AI_HOURLY_LIMIT_DESIGNER` (60), `AI_HOURLY_LIMIT_CUSTOMER` (20), both per project per hour.

## How it works

- **Scene JSON** (`shared/types.ts`, `version: 1`): one room (floor polygon in meters, wall height, openings, floor/walls/ceiling surface slots) plus a list of elements. Each element has a type, parameters (width/height/depth/…), position, rotation and **slots** (front, body, countertop, handles…). Each slot lists the allowed materials, an optional narrower list of colors, a default, and whether the customer may change it. The room has its own id and name, so a future version can hold several rooms per project.
- **Scene actions** (`shared/sceneOps.ts`): every edit (UI, undo/redo, AI) is a typed action applied by one pure function, validated with Zod.
- **Pricing** (`shared/pricing.ts`): slot price = area (m²) × (material base price + color modifier). Areas come from the geometry (cabinet fronts, countertop tops, wall area minus openings, …) or a manual override. Prices are excluding VAT; VAT is added on top and shown separately. The client shows a live price; on approval the Worker **recomputes** it from the stored scene and selections and stores a snapshot.
- **Customer access**: a 6-character code from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O/1/I). Failed lookups are rate-limited per IP. Every customer selection is validated on the server against the slot's allowed options.
- **AI**: the Worker runs a tool-use loop with Claude. Designer tools change the scene (the server applies them to a copy, so invalid calls are rejected and the client receives the final scene plus the action list for one-tap undo). Customer tools are limited to `set_customer_selection` and `explain_options`, and each call is checked against the allowed options. All calls are logged in `ai_logs`.
- **Realistic view** (`worker/src/routes/render.ts`): the "✨ Realistic view" button takes a clean snapshot of the 3D view (glass hidden, no selection outline) and sends it to an image model with a prompt listing each part's chosen finish. With `GEMINI_API_KEY` set (Google AI Studio key, `npx wrangler secret put GEMINI_API_KEY`) it uses Gemini (`GEMINI_IMAGE_MODEL`); otherwise it uses FLUX.2 on Workers AI (`FLUX_MODEL`, counts toward the free daily allowance). The button only shows when one of them is available. Limited to `AI_RENDER_HOURLY_LIMIT` images per project per hour. The image is for inspiration only; price and summary always follow the 3D scene.
- **Room scans** (LiDAR / RoomPlan): not implemented; `shared/import.ts` is the import point — a scan only needs to be turned into scene actions.

See `DECISIONS.md` for design decisions and `CREDITS.md` for asset sources.
