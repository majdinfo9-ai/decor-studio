# Decisions

Choices made while building the MVP where the brief left room, with the reason for each.

## Architecture

- **One Worker serves both the API and the frontend.** Static assets use the Workers assets binding with SPA fallback; `run_worker_first: ["/api/*"]` sends only API calls to Hono. One deploy, one URL, no CORS.
- **Shared code in `/shared`** (types, Zod schemas, geometry, pricing, scene actions) is imported by both the browser and the Worker, so the live price and the server's approval price use the same code.
- **All scene edits are typed actions** (`shared/sceneOps.ts`) applied by one pure function. The UI, undo/redo and the AI all go through it, so AI changes are validated exactly like manual ones and every AI change can be undone with one tap.
- **The whole scene is stored as one versioned JSON document** (`projects.scene_json`, `version: 1`) with a `revision` counter. Simple to save and snapshot. Edits are last-write-wins; one designer per project at a time is assumed.
- **Lazy loading:** the home page loads only ~90 KB gzipped. The 3D engine, editor, admin and customer view are separate chunks.

## Auth & security

- **Passwords:** PBKDF2-SHA256 through WebCrypto, random 16-byte salt, 100,000 iterations (the most Workers allows).
- **Sessions:** random 32-byte token in an HttpOnly, SameSite=Lax cookie (`Secure` on HTTPS). Only the SHA-256 of the token is stored in D1. Sessions last 14 days.
- **Rate limits** (D1 fixed-window counters): 10 login attempts per IP per 15 min; 12 *failed* project-code lookups per IP per 15 min; AI requests per project per hour (60 designer / 20 customer, set in `wrangler.jsonc`).
- **Customer codes** use 6 characters from 32 symbols (~1 billion combinations). Together with the lookup limit, guessing a code is not practical.
- **Uploaded files** are served from `/api/files/<random key>`, without auth, so textures and logos load in the customer view. Keys include a random UUID, so they can't be guessed. Project photo keys are only returned to staff.
- **Designers see and edit all projects**, not only their own. A small studio shares its work; per-designer ownership would need an owner column on `projects`. Only admins manage materials, users and settings, delete projects, or reopen approvals.
- **The Claude API key** exists only as a Worker secret. The browser never calls Anthropic directly.

## Pricing

- **Catalog prices exclude VAT.** Slot price = area × (material base price per m² + color modifier per m²). VAT (default 15%, set in Admin → Settings) is added on top and shown on its own line.
- **Rounded to 2 decimals per line**, then summed. VAT is computed on the rounded subtotal.
- **The server never trusts the client's total.** On approval the Worker reloads the scene, catalog and selections, drops any selection that is no longer allowed, recomputes the price, and stores a full snapshot (scene, selections, price, VAT rate) in `approvals`. If a chosen material was deactivated in the meantime, approval is refused with a message asking the customer to choose again.
- **A slot with no material assigned** (no designer default and no customer pick) is left out of the price and the summary instead of blocking approval.
- **Areas:** each element type has a formula for each slot (e.g. a cabinet front is width × front height, a countertop is width × depth, walls are perimeter × height minus openings). The designer can override any area. For custom GLB models the area comes from the real mesh surface area, measured in the browser when the model loads.
- **Materials used in an approved project can't be deleted** (checked against approval snapshots); they can be deactivated instead, which hides them from new choices.

## 3D

- **All dimensions are in meters.** Generated geometry has UVs in meters, so a texture's `tile size` (e.g. 0.6 m) maps directly to real-world scale: `texture.repeat = 1 / tile size`.
- **Built-in textures are procedural** (wood grain, marble, speckled stone, tiles, brushed metal, paint), drawn in code on a canvas and colored with the variant's color. They look consistent, load instantly and need no licences. Real photo textures can be uploaded per variant (resized in the browser to 2048 px WebP).
- **Walls between the camera and the room fade out** automatically (with their door and window frames), so the inside is always visible.
- **Lighting** uses a hemisphere light, one shadow-casting sun and an in-code light-former environment (no HDRI download).
- **Element placement:** dragging an element snaps it to the nearest wall and turns it to face into the room. Rotation is in 90° steps from the toolbar, or exact values in Properties.
- **2D plan:** an SVG editor for drawing any room shape, with 5 cm grid snapping, 90° angle snapping and typed wall lengths.
- **Walk mode** for the customer is not built (left as a TODO in the brief).

## AI

- **Model:** `claude-sonnet-5-5` as the brief asked, set by the `AI_MODEL` variable. Effort is `medium` to keep replies quick. The server-side refusal fallback is on, so a declined request is retried on a fallback model instead of failing.
- **Manual tool loop on the server**, up to 6 rounds per message. Tool calls are applied to a copy of the scene; an invalid call returns an error to the model so it can correct itself.
- **Photo assist** produces a *draft* (list of actions) that the designer reviews and applies or discards. It never changes the room without that step.
- **Customer AI** can only call `set_customer_selection` (checked on the server against the slot's allowed options, exactly like a manual pick) and `explain_options`. It can't touch the scene, prices or other projects.
- **Without `ANTHROPIC_API_KEY`** the app falls back to **Cloudflare Workers AI** (free daily allowance, `@cf/openai/gpt-oss-120b` by default (chosen after testing several free models for reliable tool use in English and Arabic)). It uses the same tools and the same server-side checks; tool results go back to the model as plain text so any Workers AI chat model works. It is less capable than Claude and has no photo assist. With neither available, the AI panel shows "AI not configured." and everything else works.
- **Files without R2:** when no R2 bucket is bound, uploads are stored in a D1 table (max ~1.9 MB each), so the app runs on accounts without R2 enabled.

- **Realistic view:** image-to-image from a 3D snapshot rather than text-to-image, so the layout and camera stay close to the real design. Gemini is preferred when a key is set (better at keeping the layout); FLUX.2 on Workers AI is the free fallback. Images are not stored; they are returned to the browser for viewing or download.

## Out of scope (by the brief)

- LiDAR / room scan import (import point: `shared/import.ts`), payments, multi-room projects (the room has its own id and name to allow it later), offline renders.
