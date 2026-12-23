# PROJECT_STATE.md

## Product name
**Leafling** (approved working product name)

## Product summary
**Leafling 2.0 (owner rebuild, 2026-12-23):** a private, iPhone-first, Hebrew RTL PWA that is a personal plant **collection catalogue, inventory and journal** — not a care planner. Three tabs (R→L): האוסף שלי (default) · רשימת משאלות · סטטיסטיקות; settings from the collection header; a floating AI collection assistant (bottom-left) and Add Plant (bottom-right). Plants are grouped by type → variety → numbered individual plants ("אלוקסיה Frydek 3"), or by location. The only care functions left are retrospective records of watering, fertilizing and pest treatment (one plant, selected plants, or all). Each user's collection is completely private (`docs/security/MULTI_USER.md`).
Removed from the active product in 2.0 (their stored data is kept, untouched, never shown): Today/tasks/reminders/schedules, identification, diagnosis, health assessment, care and propagation guides, seedlings/cuttings management (records archived and hidden), Light Meter and environment data, pets, experience profile, care push notifications, Find Plant, Botanist chat, ghost/timelapse/compare, sold/gifted/dead statuses.

## Current phase
Leafling 2.0 (collection manager) running on the preview Worker `leafling-preview`. Phase 0 platform tests on the iPhone are still outstanding. Architecture review: completed (2026-09-27).

## Source-of-truth files
- `PRODUCT_SPEC.md` — product requirements; the source of truth, wins on any conflict. Committed to the repository unchanged, as supplied by the owner.
- `ARCHITECTURE.md` — technical architecture, revision 3.1 — **approved** 2026-09-27.
- `docs/phase0/PHASE0_TEST_PLAN.md` — Phase 0 test plan.
- `PROJECT_STATE.md` — this status file.
- Approved Leafling app icon (supplied product asset; must not be redesigned or replaced): square 1254×1254 JPEG supplied by the owner in the architecture-phase conversation — variegated pothos in a smiling speckled cream pot with the "Leafling" wordmark on a cream rounded tile. Not yet in the repository; to be committed unchanged as `assets/brand/leafling-icon-original.jpg` at the start of Phase 1. Optimized derivatives are created only during implementation, using the approved crop to the inner cream tile; formats, sizes and clipping checks are in `ARCHITECTURE.md` §24.

## Approved decisions already present in PRODUCT_SPEC.md
- Web app / PWA, iPhone-first, installable to the Home Screen; not native iOS; no Mac, Xcode, App Store, private Ubuntu server or always-on personal computer.
- Code in a private GitHub repository.
- Cloudflare (Pages/Workers, D1, R2, Access) is the direction to validate, not a final choice.
- One authorized user; no app-specific email/password registration. *(Owner change 2026-10-02: three independent, fully isolated users; still no app passwords — Cloudflare Access only.)*
- Reliable cloud storage with backup and restore; local cache for partial work on weak connections; AI requires internet.
- Entire UI in Hebrew, true RTL; scientific names LTR inside RTL; metric units.
- Visual language: natural, soft, warm, lightly illustrated; warm (not black) Dark Mode.
- Exactly 5 bottom tabs: היום, מצא צמח, הצמחים שלי, המיקומים שלי, כלים. Diagnose is not a tab.
- Floating + contains exactly: זיהוי צמח, AI Botanist.
- Exactly 4 personal statuses: בהשרשה, שתיל, צמח, חולה. Wishlist is separate, not a status.
- Naming: first plant has no number; then #2, #3; never #1. Nickname changes display name only.
- Soil-check watering model; no fixed watering schedule; only a confirmed "watered" creates a watering event.
- Original photos are never modified; no AI crop/align/enhance; technical thumbnails allowed; timelapse without alignment.
- Pot and substrate are optional.
- No universal root-length rule.
- Seedling/cutting groups supported; splits preserve history; no pointless dead cards.
- Explicit plant lineage.
- Treatment completion and status changes are never automatic.
- Suggestions are never overdue; tasks and suggestions are distinct.
- Notifications only for important tasks.
- Claude API via server-side layer only; API key never in the frontend.
- Minimal relevant AI context; never the whole database or unrelated plants.
- AI proposals require explicit user confirmation; AI states uncertainty (known/likely/possible/insufficient).
- Out of scope: social, feed, news, courses, ads, Plant of the Day, QR, harvest log, aggressive gamification, Photos tab, standalone Weather tool, AI image editing.
- Data export / year summary is a future nice-to-have; a general statistics screen is out of scope.

Owner decisions recorded during architecture review (all approved; full list in `ARCHITECTURE.md` §24):
- Cloudflare Free plan for version 1; Workers Paid only after a measured, documented trigger (§21 T1–T6).
- workers.dev address initially; custom domain later.
- D1 is the durable synchronized source of truth; IndexedDB is the offline copy and pending-change queue; unsynced changes survive app close and authentication expiry.
- Sync conflicts ordered by `baseRev` + server-assigned revision / server receipt order; device clocks are metadata only; every overwritten value preserved and restorable.
- Practical low-cost backups: essential recovery in v1 including on-demand structured-data export **and** on-demand original-photo export (yearly/batched ZIPs to Files/iCloud Drive); scheduled duplicates and automated restore tests optional.
- Pl@ntNet not in version 1 (future optional integration).
- Email one-time-code authentication for the initial Cloudflare Access test.
- Timelapse and Compare use uncropped display-size copies.
- Journal video excluded from version 1.
- Derived iPhone icons use the approved crop; the original icon is preserved unchanged.
- `PRODUCT_SPEC.md` committed to the repository before implementation.
- VAPID private key only as the encrypted Worker secret `VAPID_PRIVATE_KEY` — never in D1 or any storage, including Phase 0; generated in the owner's browser.
- Photo ZIP export (175 MB / 500 MB) is a Phase 0 feasibility test with a stop rule, not an approved implementation.
- Claude: Sonnet 5 and Haiku 4.5 only, US$10/month budget cap; Opus not enabled in version 1 without explicit future approval.
- All remaining recommendations in `ARCHITECTURE.md` §24 (frontend stack, code architecture, services, schema, sync, backup specifics, notifications, Light Meter, plant data provenance, Open-Meteo, archive/delete, no manual drag sorting in v1, confidence conventions, export/statistics out of scope).

## Files created during this phase
- `ARCHITECTURE.md`
- `PROJECT_STATE.md`
- `PRODUCT_SPEC.md` (committed unchanged from the owner-supplied file; not authored in this phase)
- `docs/phase0/PHASE0_TEST_PLAN.md` (Phase 0 preparation)
- `spikes/phase0/` — Phase 0 harness (now served at `/phase0/`) and the preview Worker config that also hosts the app
- App (2026-10-02): `src/app` (React PWA), `src/worker` (API `/api/v1/*`), `src/shared` (domain + species catalog), `tests/`, `migrations/0001_app_records.sql`, `public/` (assets, icons), `assets/brand/` (approved icon original + 1024 tile), `docs/design/` (design system + rendered screens)

## Architecture status
Approved (revision 3.1, 2026-09-27; includes the VAPID and photo-export security/feasibility corrections). Architecture-review phase completed.

## Implementation status
Completed and verified locally (2026-10-02):
- Design system (cream/forest-green tokens, warm dark mode, Rubik, cards/chips/sheets, soft-masked botanical decoration), approved-icon derivatives, PWA manifest + per-build service worker that clears old caches.
- Screens: Welcome; 6-step onboarding (location, pets, interests, growing places, experience, help); exact 5-tab nav + floating + (identify, AI Botanist); Today (tasks vs suggestions, soil-check flow, calm empty states); My Plants (status tabs, wishlist, sort, grid/list, favorites, archive/trash); plant card (hero, care plan, plant memory, quick actions, journal with milestones/compare/timelapse, history filters, health cases, species info); add-plant flow per spec; rooting/germination checks; Find Plant + species pages (care/propagation/safety/problems, provenance labels); My Locations (light profile from readings, "will it fit here?"); all 10 tools (8 functional locally, pest ID / "what is this" via AI); AI Botanist, identify, diagnose (server-side, single-plant context, confidence display, no silent mutations); Settings (profile, theme, sync status, data export, conflict restore, 30-day trash).
- Backend: Access-JWT check (fail closed), idempotent server-ordered sync with preserved/restorable conflicts, write-once R2 photos with R2-verified SHA-256, Claude proxy (Sonnet 5 only in app, budget + rate limit, metadata-only logs). D1 changes are additive new `app_*` tables only.
- Verification: app + worker typecheck; 16 app unit tests + 5 harness tests pass; production build OK; local combined Worker smoke test; screens rendered in Chromium at 393×852 (light/dark), no console errors.

Multi-user isolation (2026-10-02, verified locally):
- Identity = verified Access JWT `sub` → internal user (`app_users`); browser can't choose an owner. App API no longer owner-only (Access policy decides who signs in); Phase 0 harness stays owner-only.
- D1: owner-scoped `user_*` tables, every query bound to the verified user; additive atomic migration copies v1 data under an invisible placeholder and hands it once to the verified `OWNER_EMAIL` identity; v1 tables kept untouched as backup (`migrations/0002_user_ownership.sql`).
- R2: `users/{userId}/photos/…`; v1 photos readable only by the original owner; photos `private, no-cache`.
- Device: per-user IndexedDB, `X-Leafling-User` latch (no cross-user upload of queued changes), legacy local DB imported only for the owner, sign-out / delete-local-copy in Settings.
- Tests: 18 server isolation tests (real Worker in workerd, real RS256 JWTs, legacy fixture) + 8 browser tests (same device, offline queue, legacy phone DB) — all pass; details in `docs/security/MULTI_USER.md`.
- Also fixed: first service-worker install no longer reloads the page; a new device waits for the first pull before showing onboarding.

Product fixes from real iPhone testing (2026-10-02, verified in desktop Chromium with iPhone viewport emulation — not on a real iPhone):
- Identification photos: shared `PhotoPicker` (camera and library work independently, ≤4 images, decoded preview per image, individual removal, Hebrew errors, never silent). Root cause of the missing previews: the old picker read the live `FileList` lazily after the input was reset. AI receives EXIF/GPS-free downsized JPEG copies; originals untouched.
- AI: code path is correct (`/api/v1/ai` → Worker → `claude-sonnet-5`); "AI not configured" means the Worker secret `ANTHROPIC_API_KEY` is absent on `leafling-preview` (one Worker serves everything; there is no separate production Worker).
- Light Meter: one flow (aim → "מדדי אור" → category → "שייכי לצמח" → save). Estimate from the photo's EXIF exposure (iPhone browsers have no light sensor API); only four categories, always labelled as an estimate, no lux, no scores. Photo without exposure data → honest message + user-chosen category saved as the user's estimate. Saved once, linked to the plant and its location (location profile = median); shown on the plant page; sent to the AI as an estimate.
- Pets: any number per kind (`PetEntry.id`), shared editor in onboarding + Settings; old one-per-kind profiles read without rewriting; safety warning names every affected pet by kind ("לא בטוח למיקאסה ולבייליס"); AI gets pet kinds + counts only.
- Tests: 50 unit/integration (incl. 23 server isolation) + 24 browser tests, all passing.

Light Meter as a live in-app camera (2026-10-02, owner feedback: the native photo flow was rejected):
- כלים → מד אור shows a live rear-camera preview inside Leafling (getUserMedia → muted inline video), "מדדי אור" samples ≈1.4 s of frames in memory and releases the camera; no photo is taken, stored or uploaded (not in photos, journal, timelapse or R2).
- Honest result: iPhone Safari exposes no exposure/ISO on a live stream and frames are auto-exposed, so the camera itself only concludes "אור חלש" when it stays dark at its sensitivity limit; otherwise it says it can't tell and the user names the light (hand-shadow test), saved as her estimate. No lux, no automatic "direct sun".
- "שייכי לצמח" → only the user's own plants; saved once to the plant and the measured location (location profile = median); AI gets it as an estimate.
- Camera released on leave, app hidden, interruption and after measuring; Hebrew messages for denied / no camera / busy / unsupported.
- Tests: 64 unit/integration (incl. 25 server isolation) + 33 browser (14 for the Light Meter) — all pass. Headless Chromium with iPhone viewport only; NOT yet on a real iPhone.

Product update (2026-10-02, owner requirements 1–28) — implemented, tested, deployed:
- Tools: pest ID, "what is this?" and the substrate-mix builder removed (Diagnose / AI Botanist cover them).
- Identification → My Plants: the original identification photos become the new plant's photos (first = main) via the normal pipeline; nothing stored if not saved.
- AI Botanist = real chat: per-plant history (server-written `chat`/`message` records, synced), streaming answers (SSE through the Worker), stop, retry, no duplicate answers, compact question-aware context (1 D1 round trip, 55–63 % smaller), shorter answers.
- Schema v3 (additive): `user_chat_runs`, two indexes, timing columns. Applied on the first signed-in request after deploy.
- Catalog: 14 curated + 286 catalog entries (data packs, validated, honest provenance, placeholders instead of unlicensed photos); search in Hebrew/English/scientific/synonyms; AI identifications outside the catalog stay usable.
- Measurements: `docs/perf/AI_PERFORMANCE_2026-10.md` (real production baseline: old Botanist 17 s / identify 20–29 s until any text; local streaming pipeline overhead ≈ 50 ms).
- Tests: 96 unit/integration/isolation + 51 browser tests, all passing (Chromium at iPhone size, mocked model).

Update 2026-10-04 (owner corrections from real iPhone testing) — implemented, tested in Chromium (iPhone size), deployed:
- Light Meter: live AND automatic — continuously updating scale + automatic category from shadow contrast/sharpness in the target circle (and the camera's dark limit); no measure button, no manual category, no photo. No lux: iPhone Safari (WebKit) exposes no exposure time/ISO/aperture — details and the real-iPhone checklist in `docs/LIGHT_METER.md`.
- My Locations + all "which of my plants?" selectors use ONLY the user's own plants (one shared picker: personal name first, species, current location, search, empty state). "האם צמח שלי יתאים לכאן?" no longer lists catalog species; "הוספת צמח למיקום" moves the existing plant (with confirmation and a history event), never creates one. AI Botanist plant choice uses the same picker.
- Tests: 99 unit/integration/isolation + 59 browser tests, all passing.
- Deployed: `aad09f3` → Worker version `80ba93c0`, ACTIVE at 100% (2026-10-04). Schema v3 applied in production. Real chat timings: first text 0.84–1.08 s (was 17 s before streaming); identify 11.6–18.5 s (was 20–29 s) — `docs/perf/AI_PERFORMANCE_2026-10.md`.

AI Botanist actions (2026-10-18) — natural-language plant updates from the chat (details: `docs/AI_ACTIONS.md`):
- "השקיתי את כל הצמחים במרפסת", "דישנתי את המונסטרה והפוטוס אתמול", "טיפלתי בכל הצמחים נגד אקריות עם קונפידור ב־13.10.26", "העברתי את מוצי לסלון", "תזכירי לי לבדוק את השורשים של כל הייחורים בעוד שבוע", "כל הצמחים במרפסת נבדקו היום והאדמה עדיין לחה" → confirmation card in the chat (count, action, date, product/pest, warnings, show/edit list, אישור ושמירה / ביטול); corrections in the chat ("לא לפוטוס" → "נשארו 2"); nothing written before confirmation.
- Claude only parses the sentence (allowlisted structured output, short keys of the user's own plants); targets, Hebrew dates (user time zone, weekday check), duplicates and safety are deterministic server code. Card stored in the server-only message record; execution in atomic idempotent chunks with per-plant results; success message written with the last records.
- Same records as manual actions (events, health cases reused per pest, inspection reminders → Today, moves). Safety: no repeat-pesticide scheduling, Confidor/imidacloprid vs spider-mite warning, bees, pets, label-only dosing.
- No schema change (no migration). New endpoints `/api/v1/actions/execute`, `/api/v1/actions/cancel`.
- Deployed: `46c9c7b` → Worker version `03bcabc4`, ACTIVE at 100% (2026-10-18 05:59 UTC); verify:live all checks pass (secret, bindings, schema v3, owner data intact). This docs commit gets its own build.
- Tests: 131 unit/integration/isolation (32 new) + 62 browser (3 new) + 5 harness, all passing (mocked model; Chromium at iPhone size, not a real iPhone).

Fix 2026-10-18 — bulk treatment "not visible" (details: `docs/AI_ACTIONS.md` § Incident):
- Investigated production read-only: the 26-plant treatment was fully committed (26 events dated 13.10, 26 open user-reported cases, 26 reminders, truthful success message). The records were not shown in the Journal or "חולים", History named it generically, and there was no link to the plants.
- Fixed on the read side (existing records now show, no data rewritten or replayed): health events in History AND Journal ("טיפול נגד אקריות"), "חולים" derived from open health cases, Health tab labels user reports as unverified, "צפייה בצמחים שעודכנו" (`/updates/{card}`) built from stored records, "עדכונים אחרונים מהבוטנאי" on Today, grouped reminders with per-plant completion, plant page `?tab=`.
- Tests: 138 unit/integration/isolation + 62 browser + 5 harness, all passing (26-plant bulk, legacy production record shape, reload, Sick, Journal, History, Today grouping, case reuse, no duplicates, no false success, AI context, isolation).

Incident 2026-10-18 07:01 UTC — blank app (cream background only) after deploying `be5adaf` (version `3d646a47`):
- Root cause (Worker, pre-existing since multi-user): `ensureAppSchema` shared ONE in-flight promise across all requests of an isolate. The first request on the new version was cancelled mid-query (the iPhone reloads when the new service worker activates); in Workers a promise's I/O belongs to the request that created it, so the shared promise never settled and every later request (`/api/v1/me`, sync) waited forever. Evidence (Workers analytics): on `3d646a47` only `clientDisconnected` invocations, 0 errors, CPU < 5 ms, wall time up to 229 s; previous version 188 successful requests. The app waited for `/api/v1/me` without a timeout before rendering → cream page. Not caused by the treatment/history feature code; no data affected (read-only check: 26 treatments, 26 open cases, 26 reminders intact).
- Fix: only the result is cached (`schemaReady` boolean), never a pending promise (`tests/schema-ready.test.ts` hangs on the old code). No rollback was needed.
- Blank-screen protection: boot screen from the first frame (+ refresh after 12 s), `/api/v1/me` timeout 8 s → this device's offline copy, 30 s header timeout on all API calls, error boundary per screen with a Hebrew retry/refresh screen (chunk errors reload once, dropping cached code only), `public/boot-fallback.js` (no app code needed) shows "Leafling לא נטענה" + refresh if the app's script never starts.
- `tests/e2e/smoke.e2e.ts`: production build with a real-shaped account (structure of the owner's data) → every main screen must show content (fails on page errors / empty root), also after reload, after the reminders' due date, with a hanging API, API 500s and a failed script.

AI Botanist edits, deletes and undo (2026-10-18) — details `docs/AI_ACTIONS.md` § Changing existing records:
- From the chat, after a card + confirmation: mark an issue resolved; remove a wrong issue (treatment kept, only its pest link removed); delete treatments / waterings / notes; correct event dates ("השקיתי אתמול ולא היום"); correct product or pest; cancel or move reminders; undo the last action (chat or "ביטול הפעולה" on the card) and undo the undo.
- Deterministic record matching per plant, guarded updates (no overwrite of records changed since), soft delete with audit fields, change log per card, idempotent chunks, per-plant results. No schema change.
- Production (read-only, earlier today): of the 26 plants in the 13.10 treatment, 5 are seedlings, 2 cuttings, 19 plants — "תורידי את האקריות מהשתילים" will show only those 5. Nothing was changed by this deploy.
- Tests: 154 unit/integration/isolation + 73 browser + 5 harness, all passing.

Leafling 2.0 — complete product rebuild (2026-12-23; owner specification "LEAFLING 2.0"):
- Design "Botanical Editorial": background hsl(128 22% 82%), cards/buttons/nav hsl(189 18% 73%), text/icons hsl(170 20% 24%) (exact, tested in the browser); dark theme derived from the same hues; Frank Ruhl Libre (display) + Rubik; original icon unchanged; no stock images (neutral placeholder).
- Collection: summary from real data; search (Hebrew/English/scientific/nickname); three global treatment buttons under the search; type view (2-column cards, representative photos, recent-visit order) → variety accordions → numbered plants; location view with "ללא מיקום"; dynamic chips; filters (type, variety, location, price/date ranges, store, pot, substrate, unknown values) and sorting; view/query/filters/sort/accordions/scroll preserved.
- Plant page: hero, identity, last watering/fertilizing/pest dates, three treatment buttons, tabs פרטים/יומן/גלריה; automatic journal (added, treatments, location/pot/substrate/type changes with from→to, photos) and manual entries; retrospective entries, edit/delete (last dates recalculated); gallery with multi-upload, primary photo, type/variety representative photo, metadata, delete.
- Add/edit: name suggestions (own collection first, then catalog), automatic per-variety numbering, quick-add from a variety with selective copy (location/pot/substrate/store only), drafts per user, edit with safe renumbering on type/variety change (same id, journal, photos), delete with confirmation + undo. Bulk selection by long press or the selection button (plants / variety / type / all) with keep/set/clear per field, preview, undo.
- Wishlist: type, variety, scientific name, photo, estimated price, date; transfer to the collection (prefilled; the estimate is only a suggestion; item closed only after the plant exists, never twice). Statistics: the 13 approved statistics, charts with table views; unknown prices never counted as 0; price hiding masks every money value (stats, plant page, wishlist, assistant) — presentation only.
- Operations engine (`src/worker/ops.ts`, `POST /api/v1/ops`): every collection change is ONE atomic D1 batch (constant 4 statements for any number of plants), idempotent per operation id, recorded as an `op` record with undo data; the UI reports success only after the server write and the following sync. This structurally prevents the earlier regression (an AI-claimed bulk treatment without journal records): the global "all plants" treatment covers every active plant, independent of any filter, with one consistent timestamp.
- AI collection assistant (`src/worker/assistant.ts`, `POST /api/v1/assistant`, `/assistant/confirm`): answers from a snapshot of the caller's own collection; changes are proposed as stored cards (count, items, changes) and the confirmation executes exactly the stored operation through the same engine (older cards become stale); truthful results, undo, AI action history in Settings. Refuses care/identification/diagnosis. Old Botanist/identify/diagnose/action endpoints removed (404).
- Settings: name, appearance, collection display (default view, hide prices), default sort, type/variety rename (no merge), locations, substrates, Excel/CSV export, JSON backup + additive-only restore, AI history, personal data (sync state, reload, sign-out, local copy, delete all plants with undo).
- Data: no D1 schema change and no data rewrite. Type/variety are derived at read time from the stored names (Latin genus → Hebrew catalog name); rooting/seedling records are archived by status and hidden everywhere (no archive browser); new optional fields (`typeName`, `genus`, `variety`, `purchasePrice`, `store`) are added only when a plant is edited. Local Dexie v3 adds `substrates`/`ops` stores (client-side only).
- Deployed: `eab9fb6` → Worker version `3524d49b`, ACTIVE at 100% (2026-12-23 11:44 UTC); `npm run verify:live` all checks pass (Access, `ACCESS_AUD`, `OWNER_EMAIL`, `ANTHROPIC_API_KEY` secret, D1/R2 bindings, schema v3, original data intact, owner 572 records unchanged, no orphans). Read-only model check on the owner's production records: 16 active plants → 12 types / 15 varieties, 4 rooting/seedling records hidden, no duplicate numbers, all plants with last-treatment dates from existing history, 160 journal entries shown. No migration was needed. This docs commit gets its own build (verified as the final active version).
- Tests: 81 unit/integration/isolation (collection model, ops engine incl. 120-plant single write, parallel identical ops, assistant confirm/stale/isolation) + 53 browser (34 for 2.0 flows, 11 blank-screen smoke with a real-shaped legacy account, 8 same-device isolation) + 5 harness — all passing. Headless Chromium at iPhone size with a mocked model — NOT a real iPhone.

Not done / known issues (2.0):
- Not yet tested on a real iPhone (long press, camera upload, safe areas, install). The assistant's Hebrew understanding with the real model needs a signed-in live conversation.
- Old features' records (reminders, health cases, light readings, Botanist chats) stay stored but are not shown; seedling/cutting records are hidden (archived) by design.

Earlier known issues (pre-2.0, partly obsolete):
- Live AI works in production (owner's identify ×5 and ask ×1 on 2026-10-02, all ok). The new streaming chat has not been used live yet — the dev environment cannot pass Cloudflare Access; the first signed-in chat gives real first-token timings in `npm run verify:live`.
- Catalog content is an unverified editorial draft (no primary-source check yet); no licensed plant photos added yet.
- Not readable with the current read-only credential: R2 object listing (R2 Read) and Workers Logs (Workers Observability Read). Failed AI calls are therefore also recorded as metadata rows in `user_ai_usage` (since `e99472c`).
- Automatic Light Meter not yet confirmed on a real iPhone (thresholds uncalibrated; checklist in docs/LIGHT_METER.md). Photo picker likewise (Safari camera permission prompt, inline preview, green camera indicator turning off). Android/desktop exposure metadata is deliberately not used (only meaningful in manual mode, device-dependent).
- App data lives on the PREVIEW D1/R2 (no production resources yet — creating them needs owner approval).
- Not built yet: push notifications, weather, original-photo ZIP export (feasibility pending), seedling split/thin and lineage UI, fertilizer library, external plant-name lookup, offline photo-upload retry UI. Illustrations/photos are crops of the supplied references (placeholders until final art). JS bundle ~172 KB gz (route splitting later).
- Phase 0 iPhone tests (P0-1…P0-11) not yet run.
- AI Botanist actions: real-model Hebrew parsing not yet exercised live (needs a signed-in chat); one action type per message.

## Deployment status (2026-10-02)
- Every push to `claude/gifted-gates-l6yzsf` is built and deployed by Workers Builds (`leafling-preview`, root `spikes/phase0`, `npx wrangler deploy`). Commit → build → version mapping comes from the commit's GitHub check run.
- `89c5785` (multi-user) → version `cc014dc5`; `3aeeba7` (verification tooling) → `96857cf5`; `e4f45e0` (product fixes) → `a9ed1c83-7ed1-4171-87a3-fcb575092521`, build success 13:07 UTC. The docs-only commit after it gets its own build; see its check run.
- 13:33 UTC: owner added the secret `ANTHROPIC_API_KEY` in the dashboard (version `41bb1b6b`, same script hash as `5971b03c`).
- `e99472c` (failed-AI metadata + extended verify:live) → version `dcfb0288`, ACTIVE at 100% since 13:40 UTC; secret, `ACCESS_AUD`, `OWNER_EMAIL`, D1 `DB` and R2 `PHOTOS` bindings intact (`keep_vars`).
- Verification from the dev environment works: the cloud environment has a read-only Cloudflare credential ("Cloudflare Leafling ReadOnly") injected by the proxy for api.cloudflare.com; `npm run verify:live -- <commit>` needs no variable. 2026-10-02 run: all checks pass — migration v2, 4/4 original records for the owner, nothing unclaimed, no orphan rows in any per-user table, 2 users (owner + one more), no AI calls yet.
- `94eac14` (live-camera Light Meter) → version `b344c47c`, ACTIVE at 100% since 14:02 UTC; secret and bindings intact; all verify:live checks pass. Still no AI call recorded in production (no signed-in test yet).
- The live app shows its commit in Settings (footer) and at `/version.json`.

## Cloudflare resources
Free plan only; billing alerts configured; no API tokens created by the owner. Created by the owner in Stage A (2026-09-27):
- workers.dev subdomain: `nisimy.workers.dev`
- Zero Trust team: `nisimy` (One-time PIN enabled)
- D1: `leafling-preview` (ID `be736b5f-a420-4797-8145-f710c02db8b1`)
- R2: `leafling-preview-photos` (public access disabled)
Worker `leafling-preview` + Access application: Access confirmed active (unauthenticated requests redirect to `nisimy.cloudflareaccess.com`, checked 2026-10-02). It now serves the app at `/` and the Phase 0 harness at `/phase0/`. No production resources.

## API secrets
`ANTHROPIC_API_KEY` is set as an encrypted secret on `leafling-preview` (2026-10-02, verified as a `secret_text` binding; value never read). Model `claude-sonnet-5`, app budget US$2/month (`AI_BUDGET_USD`), 20 calls per user per 10 minutes. `VAPID_PRIVATE_KEY` not yet set. Anthropic workspace `Leafling Preview` exists (US$5 prepaid, US$5 monthly limit, alerts at US$1/US$4, auto-reload off); no API key created yet.
Planned in Stage B, entered by the owner only as encrypted Cloudflare Worker secrets on `leafling-preview`: `ANTHROPIC_API_KEY` and `VAPID_PRIVATE_KEY` (generated in the owner's browser via `/keygen`; never stored in D1 or anywhere else). Plain variables: `OWNER_EMAIL`, `ACCESS_AUD`, `VAPID_PUBLIC_KEY`. Nothing secret in Git, source files, chat or frontend code.

## Pending owner decisions
- The two additional emails were added to the Access policy by the owner (2026-10-02).
- Approve creating production resources (Worker `leafling`, D1, R2) before entering real long-term data, or explicitly accept the preview resources as the interim home.
- Replace reference-derived illustrations with final art (and the requested pink-variegated Alocasia icon concept) — the approved pothos icon remains in use until a new icon file is supplied.
- Photo export mechanism (after Phase 0 P0-7).

## Next recommended step
1. Owner runs one live AI test while signed in (one identification with a photo, one AI Botanist question on a plant, one diagnosis) → `npm run verify:live` confirms the calls (status `ok`, image counts, own-plant context).
2. Optional: add R2 Read and Workers Observability Read to the read-only Cloudflare credential (photo-preservation check, error logs).
3. Real-iPhone check of the live Light Meter (permission prompt, live preview, measure, assign to a plant; camera indicator off after leaving) and the photo picker; Phase 0 iPhone tests.
