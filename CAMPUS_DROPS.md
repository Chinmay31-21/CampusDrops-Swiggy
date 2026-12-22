# Campus Drops • Team TriMomo
**Order individually. Save collectively.**

Private Swiggy Food for Thought Challenge 2.0 prototype · Engineering handoff · 16 December 2026

## 01 / Start here in VS Code

Save this file beside package.json in CampusDrops-Swiggy. Keep the generated AGENTS.md intact. Open the repository root in VS Code. Paste this into Codex.

> Read CAMPUS_DROPS.md completely, then inspect applicable AGENTS.md files, PROJECT_CONTEXT.md and reference/ if present. Check the actual checkout and report any differences. Execute Phase 2.3 only, including its Phase 2.2 checks. Make the changes locally, run verification, update the progress ledger in CAMPUS_DROPS.md, explain the changes to me in plain English and pause for review. Preserve my existing work. Do not push or deploy.

### Working agreement for Codex

You are Chinmay's technical mentor, senior engineer, database architect and product partner. He must defend every decision to Swiggy leadership. Assume no prior chat. Read this document at the beginning of each phase. Respect applicable repository instructions and newer explicit user decisions. Surface material conflicts before making an irreversible choice.

- Work in small vertical slices. Implement the requested phase, test it, show the outcome and stop for review. Never treat the list of future prompts as permission to run them all.
- Start with git status --short --branch and inspect untracked files too. Preserve the user's edits, generated framework guidance, lockfile, Git history and original reference implementation. Never reset, clean, delete a starter directory or overwrite existing files wholesale. Do not initialise another repository. Work on develop or an agreed feature branch. Keep main presentation-ready. No commit, push, public sharing, paid resources, remote migration or deployment without explicit instruction.
- No actual food order, money movement or dispatch. But the Synthetic identities should look like original workflow. Never commit credentials, provider payloads containing personal data, raw survey responses or identifiers. Keep privileged keys server-only. Label simulated values on every relevant screen.
- Use the installed framework's documentation and npm lockfile. Inspect scripts before executing them. Prefer Windows PowerShell compatible commands. For checks that require unavailable services, record the exact blocker and proceed with independent work. Never fabricate passing checks or fake live integration.
- End each phase with a short explanation, changed paths, data flow, tests actually run and results, how Chinmay can reproduce the result, remaining risks and next prompt. Update the ledger in this same file. Distinguish implemented, verified, blocked and deferred. Keep design changes in a dated decision log below.

### Progress ledger

| Phase | Status at handoff | Evidence or outstanding work |
|---|---|---|
| 1 • Product and design | Reviewed | Prior Python SQLite fixture passed 8 tests. PostgreSQL unverified |
| 2.1 • Repository | Reported complete | Chinmay31-21/CampusDrops-Swiggy private per owner, develop tracks origin/develop |
| 2.2 • Next.js | Verified 16 Dec 2026 | Root develop checkout, Node 24.2.0, npm 11.19.1, Next 16.5.2. npm list --depth=0 and build exited 0. GET / returned 200 (curl exit 0). Lint initially exited 1 on generated legacy starter output, then 0 after exclusion. Home lockfile warning is non-blocking |
| 2.3 • Foundation | Implemented and verified locally, awaiting review | Student shell, synthetic dinner previews, search, budget and empty state. Lint, strict typecheck, 3 Node tests and production build exited 0. Chrome verified images, width, budget counts, focus and search at desktop and mobile sizes (320, 390, 768, 1440 px). No database, saved preferences, real-time data or orders. Performance targets unmeasured |
| M1.0 • Integration foundation audit (21 Dec 2026) | Verified locally, publication blocked pending review | Local HEAD, develop and live remote develop match SHA-256 `77f1669200a4562d503d5edd2dfb702c321faa6b169aaf2cbed2fa2cba950220`, containing only .gitignore. Phase 2.3 still uncommitted. npm test 3/3, lint, typecheck and build exit 0; production GET / and five image assets HTTP 200. Shared base and contract v1 pending. See M1.0_ACK.md, M2_HANDOFF.md and M3_HANDOFF.md. |
| M1.0-PUBLISH • Foundation publication | Approved for private PR review | Selective 32-path foundation staged on feature/student-experience. Staged secret-pattern and metadata checks passed, npm test 3/3, lint, strict typecheck and build exit 0. Authenticated GitHub repository visibility check initially returned public. Private visibility must be confirmed before pushing. Common foundation SHA follows the approved PR merge. M1.0_ACK.md is retained locally as audit evidence. |
| M2-OPERATIONS • Core fulfilment (22 Dec 2026) | Implemented and HTTP-verified locally on `feature/restaurant-core` | M2 operations commit `68b230f8ba1cff047467058e1c57ed3cedcbb21fe70c07c614fa31769a876d99` based on common develop `a9d4d8cb8e580565f154b5a08b078332a95e602351d5f3f2a90da733a273ec4e`. SQLite schema 001 checksum unchanged. Lint, typecheck, 3/3 unit tests, production build and two-server HTTP acceptance passed. See `docs/member-02/M2-BACKEND-HANDOFF.md`. M1 consumer sync and M3 migration 002/dashboard remain integration work. |
| 3A / 3B • Database | Pending | Migrations, roles, seed, transactional functions and concurrency |
| 4 • API | Pending | Authenticated end-to-end reservation |
| 5 • Discovery | Pending | Mobile home, budget, catalogue and cart |
| 6 • Rescue and ordering | Pending | Consent, success, failure and tracking |
| 7 • Operations | Pending | Restaurant, trips and pickup |
| 8 • Business | Pending | Reconciled contribution and funnel |
| 9 • Integration | Pending | Authorised discovery plus offline fallback |
| 10 • Quality | Pending | End-to-end, resilience, accessibility and performance |
| 11 • Presentation | Pending | Private demo and five-slide case |

Decision log — Prototype defaults below are editable proposals unless explicitly fixed by the demo. Record date, decision, rationale and affected tests when changing one.

- 16 Dec 2026 • Phase 2.3 uses one fixed dinner window at Hostel Main Gate. Search and all-in budget changes stay in memory for immediate feedback. A ₹110.01 sample makes the inclusive ₹110 limit visible. Node tests cover paise, budget and IST, and Chrome checks cover filtering and recovery. System fonts and local WebP images remove remote asset requests. The historical starter is preserved and excluded from ESLint and TypeScript. No PROJECT_CONTEXT.md or reference/ was present.
- 22 Dec 2026 • Added an explicit local `RESTAURANT_01` demo session button on `/restaurant` (`KitchenDashboard.tsx`) shown only on `AUTH_REQUIRED`. It calls the existing same-origin `POST /api/v1/core/demo/session` route (still gated server-side by `ENABLE_DEMO_SESSIONS=1`, loopback host and same-origin) and refreshes `/api/v1/core/kitchen`. No schema, seed, auth boundary, credential or package changes were made. Browser UI verification could not be executed in this environment because the `chrome_devtools` MCP server is unavailable.
- 22 Dec 2026 • M2 correctness & integration pass (local, uncommitted): fixed `redeemPickup` to persist `orders.collected_at_ms`; emitted `CONFIRMED` in `drop_events` when `minimum === capacity` transitions directly to `LOCKED`; passed `newlyCreated = true` to `captureOrder` for joins on already-`CONFIRMED` drops (keeps order version at 1); clamped drop quote expiry to `drop.cutoff_at_ms` and removed redundant `rescue_offer_id` update; gated `POST /api/v1/core/demo/advance` with `isLocalDemoRequest`; polished `KitchenDashboard.tsx` (preserving prior demo-session button, adding `ACCESS_DENIED` switch, sign-out hidden while loading and disabled while pending, IST cutoff time via `formatIST`, final qty, `Collected` metric, `min-h-11`, `--accent` CTA contrast); expanded `package.json` `test` script to include `tests/core/*.test.mjs`; added isolated temp-SQLite `tests/core/workflow-integration.test.mjs`. Verified: `npm test` 9/9, `npm run lint` exit 0, `tsc --noEmit` exit 0, isolated temp-copy `next build` exit 0 (15/15 static pages, all 20 API routes + `/` + `/restaurant`), and two-server `tests/core/http-acceptance.mjs` exit 0 (confirmed `CONFIRMED|10` + `LOCKED|10` in `drop_events` and `collected_at_ms` persisted). Not verified: browser rendering (`chrome_devtools` MCP unavailable) and live running dev server config. M1 student UI (`src/app/(student)/page.tsx`) remains static fixture-only; M3 (`src/app/admin`, `src/server/ops`, `src/app/api/v1/ops`, migration `002*`) is absent from this checkout.
- 22 Dec 2026 • M2 final delivery (`feature/restaurant-core`, PR targeting `develop`): implemented nullable `actualCostPaise` on `ArriveTripRequest`/`parseTripArrival`/`arriveTrip` (SQL `NULL` preserved, no migration change needed; `001_core.sql` SHA-256 unchanged `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385`); added `provisional` and `contributionPaise` (`null` when incomplete) to `FinancialFacts`; preserved `taxPaise = 500`, `supportPaise = 400`, proposal-only trip estimates, and 1:1 `source_proposal_id`; upgraded `/restaurant` with scoped tablet-first glassmorphic light/dark CSS (`restaurant.css`), overview KPI strip, filter tabs, progress bar, menu subtotal table, trip cost/timestamp display, and `OpsPanel` wired directly to M3 `/api/v1/ops/{proposals,tickets}` (truthfully surfacing `404`/`501` until M3 merges); documented unsupported ETA revision endpoint and M1/M3 integration steps in `docs/member-02/M2-BACKEND-HANDOFF.md`. Verified: `npm test` 10/10, `npm run lint` exit 0, `tsc --noEmit` exit 0, isolated temp-copy `next build` exit 0 (15/15 static pages, 20 API routes + `/` + `/restaurant`), and two-server `tests/core/http-acceptance.mjs` exit 0 (including `actualCostPaise: null` arrival persisted as SQL `NULL`). Browser screenshots/verification remain blocked (`chrome_devtools` MCP unavailable in session). `package.json` `test` script edit left unstaged to respect M1 ownership.

## 02 / Product contract

A student dislikes tonight's prepaid mess dinner. Their spending limit applies to the final total. A normal checkout can exceed it. Test whether students trade some convenience for affordability and whether coordinated preparation and shared trips can sustain that price. Students can participate privately without organising friends, disclosing contact details or splitting bills. Include hostel, PG, rented-flat and commuter students through campus membership. A hostel address is optional.

Three connected features serve different moments.

1. **Budget Mode** filters using mandatory all-in totals. With ₹110 selected, show ₹99, ₹109 and exactly ₹110, exclude ₹110.01. Show an honest empty state with edit-budget and change-window choices. Never silently increase a budget.
2. **Campus Drops** offers one restaurant branch, one meal and portion, one approved point, one deadline and one fixed price per drop. One student can join once for one meal. No dynamic tiers. The threshold confirms the kitchen commitment. Capacity controls how many meals can be accepted.
3. **Meal Rescue** starts in regular browsing. Preserve a cart that exceeds the saved budget. Offer the same dish and portion at a different fulfilment time and location. Show savings only for comparable, valid quotes including mandatory charges. Show different meals as clearly labelled alternatives. Never switch, charge or enrol by default.

### Deterministic dinner scenario

Use a server-controlled fixture clock with a fixed service date in Asia/Kolkata. Offer reset and advance controls only to authorised local demo operators. Advancing time uses the same transition functions as scheduled jobs. Keep real audit time separate from simulated service time. Reset only isolated synthetic fixtures.

| Event | Required visible outcome |
|---|---|
| 18:45 IST, regular browsing | Paneer Rice Bowl ₹182 all-in, ₹110 budget, ₹72 over budget |
| Rescue | ₹109 all-in, save ₹73, Hostel Main Gate, join before 19:30, collect 20:00–20:15 IST |
| Before join | 9 of 10 required, capacity 20 proposed. ₹981 simulated holds, ₹0 captured. No names |
| Tenth valid join | Exactly one confirmation. 10 orders, ₹1,090 captured in simulation. Kitchen sees 10 committed, still accepting. Student sees receipt |
| Eleventh join | Capture only ₹109 more. Count 11. No second batch confirmation |
| Full or cutoff | Lock final quantity once at 20 or 19:30, whichever comes first. Reject joins at exactly cutoff. Notify kitchen of final quantity |
| Arrival | Only orders on arrived trips become eligible. Verify each opaque QR once. Show collection receipt |
| Failure fixture | 8 holds at cutoff. Release ₹872, zero captured, no preparation, show optional alternative requiring fresh consent |
| Comparison fixture | Non-equivalent portion, expired quote, full drop and no affordable offer each have truthful UI |

Use separate resets for the ten-order economics story and later joins. The legacy reference uses two of three ₹99 orders and a mocked clock. Preserve that independent regression example. Its seven tables, BEGIN IMMEDIATE and progress view are historical. The view counts expired orders and the threshold logic repeats updates after confirmation. Correct both in the new system.

## 03 / Architecture and ownership

Use a Next.js App Router modular monolith with strict TypeScript, Tailwind, Node server logic, PostgreSQL via local Supabase first, Supabase Auth and scoped Realtime. Use runtime validation such as Zod, accessible icons and lazy-loaded Recharts where useful. Prefer existing dependencies. No second backend required. Keep the generated Tailwind configuration unless a verified issue requires change.

| Location | Responsibility |
|---|---|
| src/app/(student)/ | Home at /, restaurants/[id], cart, campus-drops/[id], orders and orders/[id] |
| src/app/restaurant, operator, business | Role-specific pages. Separate authorisation for each |
| src/app/api/v1/ | Thin route handlers validating session, input and response |
| src/components/ui and src/components/shared | Buttons, money, sheets, skeletons, error and empty states |
| src/modules/ | identity, campuses, catalog, budget, quotes, meal-rescue, drops, orders, payments, fulfilment, pickup, analytics |
| src/server/ | Server-only database client, auth, jobs, payment simulator, delivery simulator and food adapter |
| src/lib/ | Pure money, time and validation helpers |
| supabase/migrations, supabase/tests, supabase/seed.sql | Versioned schema, policies, functions, test fixtures |
| fixtures/ and tests/ | Synthetic catalogue and scenarios, unit, integration, concurrency and browser tests |
| reference/ | Preserved Python and SQLite baseline if available |

Create folders when a working file needs them. Avoid duplicate pages at / across route groups. Share typed DTOs derived from database results and runtime schemas. Never pass full private rows into client components. Source of truth flows from PostgreSQL through a service to each authorised view. Server components can invoke the same service directly. Client mutations use route handlers. Realtime invalidates relevant data after commit. Re-fetch authoritative data after reconnect. No independent counters or hardcoded dashboard totals.

## 04 / PostgreSQL blueprint

Implement migrations in dependency order. Use a private application schema, least-privilege grants and row level security. Default columns are id UUID primary key and created_at timestamptz. Mutable rows add updated_at. All money columns are nonnegative integer paise, aggregate sums bigint. All times are timestamptz, displayed in Asia/Kolkata. Store server time in UTC. Use checked statuses, positive quantities, explicit nullability, named constraints and restrictive foreign keys for historical data. Fields ending _id reference the corresponding parent unless specified. Question mark means optional. U means unique. Protect history from cascading deletes.

**23 application tables** comprise 21 main tables and two audit tables. Supabase auth.users is external. Build incrementally, keeping parent and child migrations in order.

| # | Table | Fields and relationships | Purpose and constraints |
|---|---|---|---|
| 1 | profiles | id references auth.users, display_name, budget_paise?, residence_type?, is_active | Account preferences. Positive budget if set |
| 2 | campuses | name, city, timezone, is_active | Institution and local time |
| 3 | campus_memberships | profile_id, campus_id, verification_status, verified_at?, expires_at? | U(profile_id,campus_id). Require verified and unexpired |
| 4 | pickup_points | campus_id, label, instructions, latitude?, longitude?, is_active | U(campus_id,label). Approved campus gate |
| 5 | restaurants | name, external_ref?, location_label, is_active | One kitchen branch |
| 6 | role_assignments | profile_id, role, campus_id?, restaurant_id?, expires_at? | Restrict role scope. Restaurant staff require branch. Operators require campus. No self-promotion |
| 7 | restaurant_campuses | restaurant_id, campus_id, status, lead_time_minutes | U(restaurant_id,campus_id). Approved service relationship |
| 8 | meals | restaurant_id, name, description, portion_label, dietary_type, image_url?, external_ref?, is_active | Specific serving from a branch |
| 9 | drops | meal_id, pickup_point_id, restaurant_campus_id, price_paise, minimum_orders, capacity, opens_at, cutoff_at, pickup_start_at, pickup_end_at, status, confirmed_at?, locked_at?, final_quantity?, version | Positive price. 0 < minimum ≤ capacity. Ordered times. Immutable published terms |
| 10 | drop_economics | drop_id U, restaurant_settlement_paise, tax_paise, support_payment_paise, estimated_fulfilment_paise, assumption_version, is_simulated | Per-order commercial snapshot, restricted access |
| 11 | price_quotes | profile_id, meal_id, drop_id?, quote_type, meal_price_paise, delivery_paise, other_fees_paise, tax_paise, discount_paise, total_paise, budget_paise?, portion_snapshot, expires_at, source | Immutable all-in breakdown. Regular has no drop. Drop quote matches published total |
| 12 | rescue_offers | regular_quote_id and drop_quote_id reference price_quotes, is_comparable, status, shown_at, responded_at? | Same owner, typed quote pair, signed-off comparison rules. Only one accepted conversion |
| 13 | orders | profile_id, drop_id, quote_id U, rescue_offer_id? U, amount_paise, status, reserved_at?, confirmed_at?, cancelled_at?, cancellation_reason?, collected_at? | U(profile_id,drop_id). One immutable purchase amount and one lifecycle |
| 14 | payment_attempts | order_id, attempt_number, amount_paise, status, provider, provider_reference U, authorised_at?, captured_at?, released_at?, refunded_at? | U(order_id,attempt_number). One lifetime capture per order, including after refund |
| 15 | payment_events | payment_attempt_id, event_type, amount_paise, event_reference U, occurred_at, metadata | Append-only financial changes. No sensitive payloads |
| 16 | delivery_trips | drop_id, trip_number, capacity, operator_id? references profiles, status, estimated_cost_paise, actual_cost_paise?, departed_at?, arrived_at? | U(drop_id,trip_number). Positive approved carrying limit |
| 17 | trip_orders | trip_id references delivery_trips, order_id, assigned_at, unassigned_at? | One active assignment per order. Same drop, enforce capacity under lock |
| 18 | pickup_claims | order_id, token_hash U, expires_at, redeemed_at?, redeemed_by? references profiles, revoked_at? | Rotate by revoking previous claim. One active and one lifetime redemption per order |
| 19 | analytics_events | session_id, profile_id?, drop_id?, order_id?, rescue_offer_id?, event_name, experiment_group?, properties, occurred_at, event_key U | Deduplicated funnel observations. Allowlisted metadata |
| 20 | outbox_jobs | drop_id?, order_id?, job_type, deduplication_key U, payload, status, attempt_count, run_after, lease_until?, completed_at? | Reliable work and bounded retries after commit |
| 21 | idempotency_keys | profile_id, operation, request_key, request_hash, order_id?, response_status, result_ref?, expires_at | U(profile_id,operation,request_key). Store safe result references only |
| 22 | order_events | order_id, previous_state?, new_state, actor_id? references profiles, reason, occurred_at | Append-only customer order history |
| 23 | drop_events | drop_id, previous_state?, new_state, actor_id? references profiles, reason, occurred_at | Append-only batch history. Unique confirmation per drop |

### ER diagram • principal foreign keys

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : owns
    PROFILES ||--o{ CAMPUS_MEMBERSHIPS : holds
    CAMPUSES ||--o{ CAMPUS_MEMBERSHIPS : verifies
    CAMPUSES ||--o{ PICKUP_POINTS : contains
    PROFILES ||--o{ ROLE_ASSIGNMENTS : receives
    RESTAURANTS ||--o{ MEALS : offers
    RESTAURANTS ||--o{ RESTAURANT_CAMPUSES : serves
    CAMPUSES ||--o{ RESTAURANT_CAMPUSES : approves
    RESTAURANT_CAMPUSES ||--o{ DROPS : permits
    PICKUP_POINTS ||--o{ DROPS : hosts
    MEALS ||--o{ DROPS : defines
    DROPS ||--o| DROP_ECONOMICS : prices
    PROFILES ||--o{ PRICE_QUOTES : requests
    MEALS ||--o{ PRICE_QUOTES : describes
    DROPS o|--o{ PRICE_QUOTES : offers
    PRICE_QUOTES ||--o{ RESCUE_OFFERS : original
    PRICE_QUOTES ||--o{ RESCUE_OFFERS : replacement
    PROFILES ||--o{ ORDERS : places
    DROPS ||--o{ ORDERS : groups
    PRICE_QUOTES ||--o| ORDERS : accepted
    RESCUE_OFFERS o|--o| ORDERS : converts
    ORDERS ||--o{ PAYMENT_ATTEMPTS : retries
    PAYMENT_ATTEMPTS ||--o{ PAYMENT_EVENTS : records
    DROPS ||--o{ DELIVERY_TRIPS : dispatches
    DELIVERY_TRIPS ||--o{ TRIP_ORDERS : carries
    ORDERS ||--o{ TRIP_ORDERS : assigned
    ORDERS ||--o{ PICKUP_CLAIMS : issues
    ORDERS ||--o{ ORDER_EVENTS : logs
    DROPS ||--o{ DROP_EVENTS : logs
    ORDERS o|--o{ ANALYTICS_EVENTS : attributes
    DROPS o|--o{ OUTBOX_JOBS : schedules
    PROFILES ||--o{ IDEMPOTENCY_KEYS : scopes
```

Enforce cross-table invariants with composite foreign keys where possible and trusted transactional functions or triggers otherwise. A drop's meal branch and pickup campus must match its partnership. A quote must belong to the authenticated student and match meal, drop, amount and rescue pair. Validate consent, freshness and budget at reservation time. Server computes total = food + delivery + other mandatory fees + tax − discount. Reject inconsistent or negative totals. Keep a regular single-meal cart as a quote reference in v1. No real regular checkout.

Index drop discovery by (pickup_point_id,status,cutoff_at), jobs by (status,run_after), memberships by (campus_id,profile_id), orders by (drop_id,status) and (profile_id,reserved_at desc), attempts by (order_id,status), trips by (drop_id,status), events by (event_name,occurred_at). Use partial unique indexes for captured_at present, active trip assignment, unrevoked unused claim, redeemed claim and confirmation audit. Revoke expired claims before reissuing. Index frequently joined foreign keys. Validate plans against realistic seed volume.

Maintain separate read models for campus progress, my orders, kitchen quantity, assigned trips and aggregate business performance. Aggregate payment events and trip costs separately per drop before joining to avoid multiplying totals. Separate historical joins, active commitments, final quantity, captures, refunds, released holds, collected and unclaimed.

## 05 / Transaction rules and access

Keep four independent lifecycles. Allow only named transitions and audit changes in the same transaction.

- Drop goes draft → open → confirmed → locked → preparing → dispatched → pickup_active → completed or closed_with_unclaimed. Open can expire. Exceptional cancellation requires compensation. Derive partial arrival from individual trips.
- Order goes pending_authorisation → reserved → confirmed → preparing → in_transit → ready → collected or unclaimed. A failed authorisation permits retry on the same order. Reserved can expire or cancel. Exceptional cancellation is audited.
- Payment goes initiated → authorised → captured → refund_pending → refunded. Authorised can release or fail capture. Failed refunds retry with reconciliation. Preserve capture history. A hold is never revenue.
- Trip goes planned → loaded → departed → arrived → closed. Only arrived assignments are collectible. Do not mark the whole batch ready on first arrival.

### Critical writes

Use a single PostgreSQL function per business transaction or one pinned connection. Separate HTTP database calls do not form a transaction. Never make external calls while holding database locks.

1. Authenticate, claim a scoped idempotency key and compare the request hash. Replay a prior result for an identical request even after cutoff. Reject key reuse with a different payload. Never replay a raw QR secret.
2. Lock the drop FOR UPDATE. All joins, cancellation and cutoff jobs use this same lock and consistent child lock order. Read actual server wall time after waiting for the lock, or the isolated fixture clock. Recheck membership, terms, quote, budget, active status, now < cutoff and capacity. Count valid authorised reservations and confirmed active orders once each. Failed, cancelled, expired and pending attempts consume no capacity.
3. Simulate authorisation and record attempt, event and order. On the exact open-to-confirmed transition capture all eligible holds once, write one confirmation audit and enqueue a uniquely keyed kitchen update. Later joins capture only the new order. At capacity lock the final quantity. Increment version and persist the response atomically.
4. Injected capture failure must never leave a half-confirmed batch. For v1 simulator roll back the attempted confirmation and tenth join as a unit, keep the previous nine holds, report a retryable failure and audit the failed operation separately without claiming a successful capture. Recheck eligibility on retry. Real provider orchestration would need asynchronous reconciliation and compensation and is out of scope.
5. At cutoff, process due rows even if the scheduler was late. Expire underfilled drops and release every hold once. Lock confirmed quantities once. Repeated job executions do nothing. Disable new joins by time even when the scheduler is offline.
6. Before confirmation allow withdrawal and release the hold. Proposed v1 rule prohibits rejoining after withdrawal. Disclose before joining. After confirmation restrict self-cancellation. For an operator exception refund exactly once, reconcile quantity and cost, preserve other students' promises and record any shortfall. Never silently reopen a confirmed drop.
7. Lock trip and order before assignment, prevent overfill and require same drop. For pickup validate operator scope, arrival, order, capture, time window and unexpired credential. Use high-entropy opaque tokens, hash at rest, no token logs. An authenticated student can rotate a lost token. Atomically consume token and mark collected. Concurrent scans yield exactly one success. Resolve unclaimed meals explicitly after the window.
8. Commit before realtime notification. Retry outbox work with unique effect keys, lease expiry, backoff and a visible failed-job state. On ambiguous network failure look up the original request before retrying. Never show success based only on the button tap.

### Access matrix

- Derive identity from a verified session. Never trust browser-supplied identity, role, price, payment state or service time. Restrict mutation endpoints by origin and use appropriate CSRF protection. Validate input and rate-limit joins, scans and retries.
- Students read eligible campus offers, aggregate counts and their own profile, quotes, orders and receipt. Kitchen staff read assigned branch quantities and update preparation. Operators access assigned trips and verification only. Analysts see scoped aggregates. Privileged administration is separate.
- Revoke default public access. Enable RLS on exposed tables, restrict views and function execution, fix search paths for privileged functions and test grants as real restricted users. Keep service credentials out of client bundles. Protect realtime channels too. Never broadcast raw orders or payment events. Demo role switching uses isolated fixture sessions only and is disabled outside demo mode.

## 06 / Frontend to backend contracts

All paths below are relative to /api/v1. Return typed JSON with data, requestId, serverTime and version where relevant. Errors carry code, safe message and retryable. Use 401 for unauthenticated, 403 for denied, 404 for missing or hidden, 409 for conflicting state, 422 for invalid input and 503 for unavailable dependencies. Explicitly test FULL, CLOSED, QUOTE_EXPIRED, ABOVE_BUDGET, ALREADY_JOINED, PAYMENT_FAILED and TOKEN_USED. Use Idempotency-Key for retryable writes. Send amounts in paise and times as ISO instants.

| Screen or action | Contract | Authoritative result |
|---|---|---|
| Campus and budget | GET /me, PATCH /me/preferences | Eligible memberships and positive budget |
| Discovery | GET /discovery?campusId=...&budgetPaise=... and GET /drops/{id} | All-in offers, terms, progress and freshness |
| Regular cart | POST /quotes with mealId, optional dropId | quoteId, breakdown, expiry, source |
| Meal Rescue | POST /rescue with regularQuoteId, POST /rescue/{id}/decision | Comparable quote or empty result. Accept or decline explicitly |
| Join | POST /drops/{id}/join with quoteId, optional rescueOfferId, acceptedTermsVersion | orderId, orderState, paymentState, dropState, activeCount, version |
| Tracking | GET /orders and GET /orders/{id} | Owner-only receipt and trip readiness |
| Recovery | POST /orders/{id}/cancel or /orders/{id}/payment-retry | Released, retry result or exception policy |
| QR | POST /orders/{id}/pickup-token | One-time secret to render privately. No-store response |
| Restaurant | GET /restaurant/drops and POST /restaurant/drops/{id}/prepare or /ready | Committed and final quantity plus preparation state |
| Operator | POST /fulfilment/trips, /fulfilment/trips/{id}/depart and /arrive | Validated assignments, timestamps and cost |
| Verify | POST /fulfilment/verify-pickup with token and tripId | Atomic collection result |
| Business | GET /analytics/overview with campus and date range | Role-filtered reconciled metrics and assumptions |

Bind acceptedTermsVersion to immutable published terms (for example a terms digest), separate from changing progress version. Add authorised internal operations for fixture reset, time advance, refunds and job processing. Never expose unrestricted state setters. Record offer impressions separately from quote creation. Validate every route with at least one success, one denial and one invalid transition where applicable.

## 07 / Swiggy-style visual brief

The student experience should feel like a feature inside an Indian food delivery app. Keep Team TriMomo prototype identification visible. Use original or authorised imagery. Do not imply official endorsement. These are proposed design tokens, not verified brand specifications.

- White canvas, warm orange #FF5200 for emphasis, dark ink #202124, muted #60646C, pale surface #F7F7F8, light peach #FFF3EC for rescue, green #137547 for confirmed status. Use darker orange #C23B00 behind small white CTA text. Check actual contrast. Use a local system sans or bundled licensed font. Bold meal names, tabular ₹ totals, modest shadows, 12–18 px corners, 8 px spacing scale.
- Design mobile first at 360–430 px. Test 320, 390, 768 and 1440 px. Top row shows campus, pickup selector and profile. Follow with search, budget pill, meal windows and a prominent Campus Drops section inside regular browsing. Use appetising consistent thumbnails, portion, veg indicator, restaurant, all-in price, distance or time only when known. Keep home useful without banners or charts. Bottom navigation for Home, Drops and Orders.
- Cart shows the original total and shortfall. Open an accessible Meal Rescue bottom sheet with comparable food image, ₹182 to ₹109, ₹73 difference, required pickup, cutoff, progress and a clear decline action. Preserve the cart on decline. Separate review and explicit Join for ₹109. State hold, release and cancellation terms before consent.
- Drop detail shows “9 of 10 needed”, then “Confirmed · 10 of 20 places filled”. Separate confirmation threshold from remaining capacity. Use server-relative countdown. Sticky action above safe area, disabled while pending. Announce status changes. No fake countdown, fake ratings or fabricated urgency.
- Tracking distinguishes held, charged, released, refund pending, kitchen preparation, trip arrival and collected. Include QR rotation, expired or used code, delayed arrival and failed-drop alternatives. Show “₹0 charged” only after release is confirmed.
- Restaurant prioritises counts and deadlines. Operator prioritises trip and scan. Business uses compact desktop tables, charts and a readable mobile summary. Share type, spacing and colour across all views. Never show dashboard controls inside the student flow.
- Support keyboard, focus restoration, visible focus, descriptive alt text, labelled controls, reduced motion and 44 px touch targets. Include skeleton, empty, stale, offline, retry and permission-denied states. Avoid layout shift. Test with long restaurant names and larger text.

## 08 / Low latency is an acceptance criterion

These are proposed engineering targets. Record measured results separately. Dev server boot and first compilation do not measure end-user performance.

| Metric | Initial target | Measurement |
|---|---|---|
| Visible tap feedback | ≤100 ms | Tap to pending UI, never premature confirmation |
| Warm discovery and drop detail | p95 ≤250 ms | HTTP request to response, same-region test client |
| Warm join with simulated payment | p95 ≤500 ms | Request through committed response, include lock wait |
| Kitchen and business updates | p95 ≤1 s | Commit to visible change in separate sessions |
| Mobile page experience | LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1 | p75 field goals. Report lab proxies separately |

- Use production build and start for measurement. Document machine, location, network profile, seed size, sample count, cold versus warm, concurrency, p50, p95, error rate and failures. Warm up then run at least 100 reads and 100 distinct valid joins across resettable drops. Separately exercise 20 simultaneous contenders for one slot. Report contention outcomes independently. Measure rendering and database timing separately using request IDs without personal data.
- Keep backend and database close. Use pooled connections, one transactional reservation call, indexed bounded queries and parallel independent reads. Inspect slow plans. Avoid fetching every order to render counts. Keep charts and QR libraries off the home bundle. Use sized responsive images and local fonts.
- Cache public catalogue data briefly with invalidation. No shared caching of private data, tokens, session-specific quotes or payment state. Always revalidate capacity and price on write. Optimistically render only pending feedback. Treat stale data as stale. Subscribe by scope, ignore older versions, refetch on reconnect, use bounded polling with backoff while visible if disconnected.
- External discovery stays outside join. Use timeout, bounded retries for safe reads and labelled cached or synthetic fallback. No third-party call in the locked section. Never weaken payment or capacity correctness for speed. Record missed targets and retest the slowest layer.

## 09 / Business evidence and demo

Fixture per order ₹109 customer total, ₹78 kitchen settlement, ₹5 tax, ₹4 payment and support, ₹12 forecast fulfilment. At ten captured orders ₹1,090 gross value minus ₹780, ₹50, ₹40 and ₹120 leaves **₹100 estimated contribution before fixed costs**. At ₹240 total trip cost contribution becomes **−₹20**. Never call gross value profit. Display assumptions and actual recorded trip costs separately. Use actual trip cost when complete, otherwise label the forecast. Never deduct both. Show refunds, uncaptured holds and sunk costs separately. Flag incomplete exceptional settlements as provisional.

Track budget_set, regular_cart_over_budget, rescue_offer_shown, rescue_offer_accepted, drop_joined, drop_confirmed, payment_captured, drop_failed, payment_released and pickup_completed. Derive financial totals from deduplicated payment records. Count distinct opportunities within a fixed cohort and time range. Show numerator and denominator, and “insufficient data” for zero denominators.

- Rescue acceptance = accepted offers / shown offers. Fulfilment = collected rescue orders / shown offers. Never equate a join with a recovered sale.
- Budget fulfilment = eligible budget sessions with a collected within-budget order / eligible budget sessions. Failure = expired underfilled drops / eligible closed drops. Report cancellations separately.
- On-time availability = meals ready by promised window end / promised meals. Collection = collected / available meals. Include repeat participants, trip cost per fulfilled order, rider earnings per hour where measured, student trust and refund resolution.
- Test one campus, two approved points, three restaurants, two meal windows daily over four weeks. Compare eligible treatment and control campus-time windows accounting for spillover and displaced full-price transactions. Compare contribution per eligible opportunity. Validate restaurant settlements, safe carrying limits, gate access, demand density and wait tolerance. Do not invent survey results.
- Earlier survey “Added to Cart, Back to Mess — But Why?” had 22 questions at handoff. Q18–22 cover 15–25 minutes for ₹30–50, designated pickup, private payment, 19:30 preorder and ₹149 regular versus ₹99 delayed pickup. Earlier respondents may lack these. Use anonymised per-question denominators and segment by residence, budget, abandonment reason and prepaid meals. Separate stated intent from observed behaviour. Compare against 99 Store, EcoSaver, Toing and Student Rewards after verifying current offerings.

## 10 / Copy one prompt at a time into Codex

For every prompt read this file first, inspect current state, implement only the requested scope, perform the named checks, update the ledger and pause. Preserve baseline behaviour. Prefer a small working flow over many disconnected mock screens. If time is short prioritise the tenth join, missed minimum, synced views and credible economics before optional polish.

### Phase 1 • Design review, already completed
> If the product contract changes, review affected schema, permissions, economics and tests. Explain trade-offs and record agreed decisions before implementation. Preserve the original SQLite fixture. Do not restart discovery from scratch.

### Phase 2.1 • Repo recovery only
> Check the current branch, remote and working tree. Keep the existing CampusDrops-Swiggy checkout. Report divergence or unexpected files without discarding work. Do not rerun create-next-app.

### Phase 2.2 • Starter verification
> Inspect package.json, package-lock.json, next.config.ts, generated AGENTS.md and actual root paths. Confirm npm and Node versions. Check npm list --depth=0. If dependencies are missing and the lockfile is consistent, use npm ci in the repository root with no dev server using node_modules. Run npm run lint, npm run build and smoke-test /. Capture exit codes. Diagnose the first real error. The ignored lockfile in the Windows user home is outside the repo. Leave it alone. Investigate Turbopack root only if a real resolution problem remains.

### Phase 2.3 • First implementation
> Complete 2.2 checks first. Resolve local issues within scope. Inspect any leftover campusdrops-starter and ignore it from tooling without deleting it. Preserve generated framework rules and add a short pointer to CAMPUS_DROPS.md outside generated sections if safe. Replace the default page with a responsive Swiggy-style student shell using clearly labelled synthetic discovery data. Add design tokens, reusable price and status components, pure paise and IST helpers, minimal tests and a project README. Wire budget chips and empty state. No fake successful actions. Verify lint, typecheck, build, mobile and desktop. Report what is still fixture-only.

### Phase 3A • Database foundation
> Inspect local Supabase and Docker availability. Create ordered migrations for the 23-table blueprint, grants, RLS, role fixtures, indexes, immutable terms and scoped read models. Explain the ER relationships. Add deterministic synthetic seeds for two campuses, distinct users and branches, nine holds, eight holds, full and expired scenarios. Test clean migration on a disposable local database and cross-role denial. Never reset a shared database. If local services cannot run, prepare migrations and tests and mark execution pending.

### Phase 3B • Transactions and resilience
> Implement the transaction rules in section 05, a fixture clock, outbox and retry handling. Test using independent PostgreSQL connections. Cover tenth and eleventh joins, last-slot race, exact cutoff and join-versus-cutoff, duplicate request, failed capture, payment retry, cancellation on each side of confirmation, release, refund, split trips and QR reuse. Assert counts, money and audit events after each race. Repeat to expose intermittent failures.

### Phase 4 • First integrated flow
> Implement authenticated server adapters, validation and the API contract for discovery, quotes, join and my order. Connect one student page to the real local database. Demonstrate 9 to 10, refresh persistence and scoped kitchen count from another session. Add a cutoff worker and deterministic job trigger. Test denied identity spoofing and duplicate submissions. Provide a reproducible local startup sequence.

### Phase 5 • Student discovery
> Complete the Swiggy-style mobile experience in section 07. Connect campus selection, Budget Mode, regular browsing, restaurant detail, drop detail and single-meal cart to server data. Verify ₹110 and ₹110.01 boundaries, empty state and saved budget. Ensure ₹182 enters only through regular browsing. Test keyboard and responsive layouts.

### Phase 6 • Meal Rescue and order lifecycle
> Implement the comparison and consent sheet, idempotent join, private order history, payment state, cancellation, failed minimum, release and optional alternative. Preserve original cart on decline. Test stale quotes, portion mismatch, two tabs, network interruption, successful recovery, tenth join and cutoff failure through browser and database assertions.

### Phase 7 • Kitchen, delivery and pickup
> Implement assigned restaurant and operator views with scoped live updates, confirmation versus locked quantities, prep, trip allocation, partial arrival, QR issue, rotation, scan and unclaimed closure. Verify two trips, wrong operator, premature scan, concurrent replay and refresh. Ensure one student's collection never marks another as collected.

### Phase 8 • Business dashboard
> Build aggregate analytics from the same orders and events. Show ₹1,090 gross and ₹100 forecast for ten orders, then test two ₹120 trips yielding −₹20. Include refunds, funnel denominators, repeat usage and data-source labels. Simulate a dashboard disconnect and verify recovery without double counting. Reconcile every tile against an independent query.

### Phase 9 • MCP and offline operation
> Check authorised tools and current Food MCP documentation at https://mcp.swiggy.com/builders/docs/reference/food/ before making integration claims. Implement read-only discovery and menu lookup only where permitted through a typed adapter. Keep negotiated prices, pooling, dispatch and payments simulated. Test unavailable credentials, timeout, stale data and fixture fallback. Run the entire preinstalled local stack without internet, including local images and fonts. Record which calls were genuinely verified.

### Phase 10 • Release verification
> Run clean build, lint, type tests, unit, PostgreSQL concurrency, role isolation and Playwright multi-session flows. Measure the section 08 targets on a production build. Profile and fix bottlenecks, rerun checks and report evidence. Test mobile widths, keyboard navigation, slow network, stale subscriptions, offline demo and reset. Document remaining risks and private deployment options. Do not deploy.

### Phase 11 • Leadership walkthrough
> Prepare a private 90-second walkthrough, fallback recording plan, five-slide narrative and leadership Q&A. Show the student, kitchen and business views together. Demonstrate the tenth join, collection and failed drop. Explain why ten is illustrative, commercial sensitivity, displaced sales, privacy and operational risks. Identify real evidence versus synthetic data. Verify current competition rules, registration and deadline before any submission. Do not submit or publish.

Historical planning context gave 70% business case and 30% prototype, a maximum five-slide PDF and a listed deadline of 22 December 2026 at 23:59 IST. Verify at https://www.foodforthoughtchallenge.in/ and https://tally.so/r/o9RLeO before relying on these details. Suggested slides cover campus evidence, solution, journey, impact and execution.

### Resume after any interruption

> Read CAMPUS_DROPS.md and the actual Git diff. Identify the last verified result and the first unfinished acceptance check in the current phase. Resume that phase only. Preserve edits, rerun affected tests, record evidence and blockers, then stop for my review.

### Final acceptance

A fresh private checkout can follow README to install locked dependencies, configure local synthetic data, run checks and start the prototype. One student's action changes every relevant authorised view through the same persistent data. A failed drop charges zero. Capacity and pickup withstand contention. Monetary totals reconcile after retries and refunds. The team can repeat the walkthrough offline. Every reported number has a source, assumption or measurement label.
