# M2 backend handoff

## Verified baseline and implementation

- Repository: private `CampusDrops-Swiggy` (`isPrivate: true`, `visibility: PRIVATE` verified via `gh repo view`).
- Branch: `feature/restaurant-core`.
- Common merged `develop` baseline: `a9d4d8cb8e580565f154b5a08b078332a95e602351d5f3f2a90da733a273ec4e` (PR #2 merge).
- Prior operational HEAD before final delivery commits: `5c179af4e42ec0f00b76afc99d771a71a916089f678caefed030a324a7da8e8a` (`Document handoff`).
- Canonical contract: [`src/contracts/v1.ts`](../../src/contracts/v1.ts). This is the wire source of truth; adapters should import it rather than define parallel status or response types.
- Migration `001_core.sql` SHA-256: `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385` (immutable; unchanged).
- Runtime: Node `v24.22.0` and built-in `node:sqlite`. No added npm dependencies or `package-lock.json` changes.
- Fulfilment, trips and payments are local simulations. Nothing sends a real order, payment or dispatch.

### Agreed compatibility corrections (final delivery)

1. **Proposal trip estimates stay proposal-only:** `publishApprovedDrop` takes no trip cost override; `assignPlannedTrip` stores `estimated_cost_paise = 12000` only for the `DROP_001` baseline and `NULL` for all other drops.
2. **Nullable `actualCostPaise` on arrival:** `ArriveTripRequest.actualCostPaise` is now `Paise | null`. `parseTripArrival` normalizes omitted/`null` to `null` and `arriveTrip` persists SQL `NULL` without inventing trip costs.
3. **Unknown financials stay `NULL` & contribution is provisional when incomplete:** `FinancialFacts` exposes `provisional: boolean` and `contributionPaise: Paise | null`. Whenever `completeCosts` is `false` or any required cost field (`settlementPaise`, `taxPaise`, `supportPaise`, trip `actualPaise`) is `NULL`, `provisional` is `true` and `contributionPaise` is `null`.
4. **Fixed synthetic amounts preserved:** `taxPaise = 500`, `supportPaise = 400` per order (`DEFAULT_TAX_PAISE` / `DEFAULT_SUPPORT_PAISE`).
5. **One published drop per proposal:** `drops.source_proposal_id TEXT UNIQUE` enforces idempotent 1:1 proposal publication.
6. **Transaction-aware publication preserved:** `publishApprovedDrop(tx, proposalId, revision, terms)` executes inside M3's `core.database.transaction` callback.
7. **Immutable migration `001_core.sql`:** SHA-256 verified unchanged at `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385`. No new migration was required because `delivery_trips.actual_cost_paise` is already nullable.
8. **Unsupported ETA operations (explicit):** `drops.revised_eta_ms` and `Drop.revisedEta` exist as nullable fields, but M2 implements **no ETA revision endpoint**. Delay reporting uses M3's `POST /api/v1/ops/tickets` once M3 is integrated.
9. **Local demo clock guard:** `POST /api/v1/core/demo/advance` now enforces `isLocalDemoRequest(request)` (`ENABLE_DEMO_SESSIONS=1`, loopback host, same-origin), returning `404 NOT_FOUND` otherwise.
10. **Correctness fixes:** `redeemPickup` persists `orders.collected_at_ms`; `joinDrop` emits both `CONFIRMED` and `LOCKED` `drop_events` when `minimum === capacity`; joins on already-`CONFIRMED` drops pass `newlyCreated = true` so order `version` stays `1`; `DROP` quote expiry is clamped to `drop.cutoff_at_ms`.

The canonical contract defines `Role`, `Session`, `DropState`, `OrderState`, `PaymentState`, `Drop`, `DropItem`, `MenuMeal`, `Quote`, `JoinRequest`, `Joined`, `Order`, `KitchenRecord`, `DeliveryTrip`, `FinancialFacts`, `CoreActivityPage`, API envelopes, errors, aliases and route constants. Important lifecycle mapping:

| Operation meaning | Canonical drop state | Canonical trip state | Canonical order state |
|---|---|---|---|
| Threshold locked | `LOCKED` | `PLANNED` | `CONFIRMED` |
| Kitchen starts / finishes | `PREPARING` / `READY` | `PLANNED` | `PREPARING` / `READY` |
| Simulated dispatch | `HANDED_OVER` | `DEPARTED` | `IN_TRANSIT` |
| Simulated arrival | `HANDED_OVER` | `ARRIVED` | `READY` |
| Pickup verified | `COMPLETE` when all orders are collected | `ARRIVED` | `COLLECTED` |
| Pickup window closes with meals left | `CLOSED_WITH_UNCLAIMED` | `ARRIVED` or `CLOSED` | `UNCLAIMED` |

The contract has no `DropState` members called `DISPATCHED` or `ARRIVED`; those facts belong to the existing trip lifecycle, while the drop uses `HANDED_OVER`. No second status enum was added.

## SQLite architecture and initialization

The app, core API and M3 adapters share one SQLite file through `getCoreDatabase()` and `DatabasePort<SqliteTransaction>`. `BEGIN IMMEDIATE` serializes writers across Node server processes. SQLite runs with foreign keys, WAL and `synchronous=FULL`; the database, WAL and SHM files have private permissions and must stay outside Git.

Default path is `${XDG_DATA_HOME:-~/.local/share}/campus-drops-swiggy/core.sqlite` on macOS/Linux, or `%LOCALAPPDATA%/campus-drops-swiggy/core.sqlite` on Windows. Override it with `CAMPUS_DROPS_DB_PATH`.

Migration 001 creates these tables:

- Identity and scope: `campuses`, `profiles`, `campus_memberships`, `restaurants`, `restaurant_campuses`, `pickup_points`, `role_assignments`, `demo_principals`, `user_sessions`.
- Catalogue and commercial terms: `meals`, `demo_state`, `drops`, `drop_items`, `price_quotes`, `rescue_offers`.
- Orders and simulated money: `orders`, `payment_attempts`, `payment_events`, `idempotency_keys`.
- Operations and audit: `delivery_trips`, `trip_orders`, `pickup_claims`, `drop_events`, `order_events`.

Schema checks and unique indexes protect scope and state references, one active trip assignment per order, one active pickup claim per order and one successful pickup redemption per order. Pickup claims store a SHA-256 token hash. Session rows store a SHA-256 cookie-token hash.

From the repository root, install locked dependencies (`npm ci` only when `node_modules` is missing and no dev server is running), then use a stable local database path and (only when testing pickup credentials) a stable pickup signing secret across server restarts:

```sh
npm ci
export CAMPUS_DROPS_DB_PATH="$HOME/.local/share/campus-drops-swiggy/core.sqlite"
export ENABLE_DEMO_SESSIONS=1
# Required only for pickup-credential issuance/redemption (>= 32 bytes; keep private, never commit):
export CAMPUS_DROPS_PICKUP_SECRET="$(openssl rand -hex 32)"
node scripts/core-db.mjs init
node scripts/core-db.mjs status
npm run dev
```

`CAMPUS_DROPS_PICKUP_SECRET` must contain at least 32 bytes. Generate it once for the local environment, keep its value private and keep it unchanged across restarts; do not paste it into a handoff or log. The pickup endpoint returns `503 UNAVAILABLE` if it is absent or too short. Demo session creation (`POST /api/v1/core/demo/session`) and demo clock advance (`POST /api/v1/core/demo/advance`) require `ENABLE_DEMO_SESSIONS=1`, a loopback hostname, and a same-origin request.

`init` and application startup run the same sorted, checksummed migrations and insert-only seed. Seed startup never resets existing orders or rewinds `demo_state`. There is no reset command. The HTTP acceptance harness creates a distinct temporary database and does not use this configured development file.

**Migration coordination:** migration 001 is published and immutable. M2 added no new tables and did not change its checksum. M3 owns migration `002`; it can add proposal/dashboard schema against the existing core table names and use the shared transaction callback. No M2 migration 003 is currently needed. If M3 finds a missing core fulfilment column, coordinate an agreed later migration before changing the schema. Do not open a second SQLite file.

## Sessions, aliases and role scopes

Create a synthetic session with `POST /api/v1/core/demo/session` and `{ "actorAlias": "STUDENT_10" }`. The server resolves the alias in `demo_principals`, then reads the role and scopes from active database assignments. The request cannot choose a role, user ID, campus or branch. The JSON response contains `{ session, expiresAt }`; the opaque token is returned only as `Set-Cookie: campus_drops_demo_session=…; HttpOnly; SameSite=Lax`. Cookie lifetime is 12 hours. HTTPS requests also receive `Secure`.

`DELETE /api/v1/core/demo/session` revokes the persisted session and clears the cookie. All protected handlers resolve the cookie server-side and recheck active profile, campus and role assignments on the operation.

| Alias | Role | Synthetic profile ID | Scope |
|---|---|---|---|
| `STUDENT_01` | Student | `265ab34f-cbc7-5804-9dc8-eed01cff6d81` | North Campus |
| `STUDENT_02` | Student | `f5ed042f-291b-52bd-a4d2-a9108a7dcdeb` | North Campus |
| `STUDENT_03` | Student | `436d2cc3-7664-5f13-a942-d756c60032b2` | North Campus |
| `STUDENT_04` | Student | `757a0c3c-6e4c-5c19-833a-4f652221d951` | North Campus |
| `STUDENT_05` | Student | `e13879ec-8669-5d91-a60f-6f52ae14a46b` | North Campus |
| `STUDENT_06` | Student | `fe709316-e3e8-5e83-a1b4-1d56c898838a` | North Campus |
| `STUDENT_07` | Student | `d2063edb-4017-50fe-a4df-96b2feac5b6e` | North Campus |
| `STUDENT_08` | Student | `8682a00f-a4a6-50b0-8033-032be342feb2` | North Campus |
| `STUDENT_09` | Student | `20a166dd-4393-555a-8dae-e09aa56e59cb` | North Campus |
| `STUDENT_10` | Student | `3ace0b1b-4dc5-57b4-bcc3-ceedb1570905` | North Campus |
| `RESTAURANT_01` | Restaurant | `bf6f0283-44e7-518c-bebf-334fe4d0d3ec` | Branch `fec1a833-fe17-5f39-a795-515b10e8f461`, North Campus |
| `ADMIN_01` | Admin | `6dce187f-0746-5a3c-884b-9cbaed2aef58` | North Campus |

Restaurant and meal mappings are stable UUIDv5 aliases in `fixtures/core/seed.ts`:

| Alias | ID | Seed record |
|---|---|---|
| `CAMPUS_001` | `931725de-51cf-5da1-b1c2-fdb7b4d05dbf` | North Campus |
| `BRANCH_01` | `fec1a833-fe17-5f39-a795-515b10e8f461` | Campus Kitchen branch (`restaurants.id`) |
| `PARTNERSHIP_01` | `3fef942c-0ad3-594d-91a2-48ab125381df` | Branch/campus partnership |
| `GATE_01` | `962507f1-ba0d-5491-968a-7b66926a2e5b` | Hostel Main Gate |
| `DROP_001` | `46e26b7f-58e6-5fcf-a1e0-1049a9b5c639` | Main dinner drop |
| `MEAL_001` | `22f01637-f6c3-5f90-b3fe-8d835e034666` | Paneer Rice Bowl |
| `MEAL_002` | `99693769-6542-57ad-a783-4d83f621eb3f` | Veg Kathi Rolls |
| `MEAL_003` | `9f27dc7f-f901-5cea-9c02-2f04628e65d2` | Veg Dum Biryani |
| `ITEM_001` | `1728026d-eb1f-5bf3-a19d-1534e0ce05dc` | Drop item for Paneer Rice Bowl |
| `ITEM_002` | `fef5343b-2c54-5c81-9c6e-5869286f11f0` | Drop item for Veg Kathi Rolls |
| `ITEM_003` | `8fdca6c5-56a9-5498-a828-b0809c391dad` | Drop item for Veg Dum Biryani |
| `ORDER_10` | `2048f8bb-37c6-5c40-85df-b95e040d582c` | Deterministic tenth reservation for `STUDENT_10` |
| `TRIP_01` | `e6fa6df0-bb67-511b-976f-973f61dddfc8` | Planned trip assigned when `DROP_001` locks |

`RESTAURANT_01` is the staff profile alias; `BRANCH_01` is the restaurant branch ID. `ADMIN_01` is the only seeded simulated dispatcher/operator. There is no separate courier or operator role. Restaurant sessions can read and update their assigned branch kitchen. Admin sessions can mutate and read only campuses with an active admin assignment. Student order reads and pickup credentials are owner-only. Out-of-campus or out-of-owner resources are hidden with `404`; role failures return `403`.

## API inventory and examples

Every successful HTTP response is `{ "requestId", "serverTime", "data" }`; failures use `{ "requestId", "error": { "code", "message", "retryable" } }`. Responses are `Cache-Control: no-store`. Amounts are integer paise and instants are ISO 8601.

| Method | Path | Role and scope | `data` |
|---|---|---|---|
| `POST` | `/api/v1/core/demo/session` | Loopback, demo enabled | `{ session, expiresAt }`; sets cookie |
| `DELETE` | `/api/v1/core/demo/session` | Current valid session | `{ revoked: true }`; revokes and clears cookie |
| `GET` | `/api/v1/core/me` | Any valid role | `Session` |
| `PATCH` | `/api/v1/core/me/budget` | Student | `{ budgetPaise, preferenceVersion }` |
| `GET` | `/api/v1/core/menu` | Active campus or branch scope | `MenuMeal[]` |
| `GET` | `/api/v1/core/drops` | Active campus or branch scope | `Drop[]` |
| `GET` | `/api/v1/core/drops/:id` | Active scope | `Drop` |
| `POST` | `/api/v1/core/quotes` | Student | `Quote` |
| `POST` | `/api/v1/core/drops/:id/join` | Student | `Joined` (`{ order, drop }`) |
| `GET` | `/api/v1/core/orders` | Student, own orders | `Order[]` |
| `GET` | `/api/v1/core/orders/:id` | Student, owner only | `Order` |
| `POST` | `/api/v1/core/orders/:id/cancel` | Owner, cancellable open hold | `Order` |
| `GET` | `/api/v1/core/kitchen` | Restaurant branch only | `KitchenRecord[]` |
| `POST` | `/api/v1/core/drops/:id/transition` | Restaurant branch | `RestaurantDropTransitionResult` |
| `POST` | `/api/v1/core/trips/:id/dispatch` | Admin campus | `TripMutationResult` |
| `POST` | `/api/v1/core/trips/:id/arrive` | Admin campus | `TripMutationResult` |
| `POST` | `/api/v1/core/orders/:id/pickup-credential` | Student, owner only | `PickupCredential` |
| `POST` | `/api/v1/core/pickups/redeem` | Admin campus | `PickupRedemption` |
| `POST` | `/api/v1/core/drops/:id/close-unclaimed` | Admin campus | `CloseUnclaimedResult` |
| `POST` | `/api/v1/core/demo/advance` | Admin campus | `{ serviceTime, version, closedDropIds }` |

Regular meal browsing uses `GET /menu` and a regular quote. M2 does not implement a full-price regular order endpoint; the working purchase path here is a pooled drop reservation.

### M1 student transport

Create one browser session with `POST /demo/session` and `credentials: "same-origin"`; the browser retains the HttpOnly cookie without reading it. Read `GET /me`, `GET /menu`, `GET /drops` and `GET /drops/:id` through the contract. For budget persistence, send `{ "budgetPaise": 11000, "expectedVersion": 1 }` to `PATCH /me/budget`; replace the expected version with the returned `preferenceVersion` after each save.

For a regular meal selection, load the meal from `GET /menu` and request a comparable baseline quote:

```http
POST /api/v1/core/quotes
Content-Type: application/json
Idempotency-Key: student-regular-quote-01

{"kind":"REGULAR","mealId":"22f01637-f6c3-5f90-b3fe-8d835e034666"}
```

For a pooled offer, send `{ "kind":"DROP", "dropId":"46e26b7f-58e6-5fcf-a1e0-1049a9b5c639", "itemId":"1728026d-eb1f-5bf3-a19d-1534e0ce05dc", "regularQuoteId":"<regular quote id>" }` to `/quotes`. Comparable Meal Rescue is represented by `comparable`, `savingPaise` and `rescueOfferId` on `Quote`; it requires the same meal and serving. Show it for review, then require explicit student consent before sending the rescue ID in the join request.

```http
POST /api/v1/core/drops/46e26b7f-58e6-5fcf-a1e0-1049a9b5c639/join
Content-Type: application/json
Idempotency-Key: student10-drop001-join-v1

{"quoteId":"<drop quote id>","itemId":"1728026d-eb1f-5bf3-a19d-1534e0ce05dc","acceptedTermsVersion":"<quote termsVersion>","rescueOfferId":"<quote rescueOfferId when explicitly accepted>"}
```

Omit `rescueOfferId` for a direct drop quote. The accepted main seed response has an `Order` with `orderStatus: "CONFIRMED"`, `paymentStatus: "CAPTURED"`, `amountPaise: 10900`, `pickupEligible: false`, and a `Drop` with `status: "LOCKED"`, `activeCount: 10`, `finalCount: 10`, `version: 10`. Its persistent order ID is `2048f8bb-37c6-5c40-85df-b95e040d582c`. Re-read `/orders` or `/orders/:id` after refresh; both are database-backed owner reads.

`Order.pickupEligible` becomes true only for a captured, arrived order during its pickup window. When true, call the pickup credential route with an `Idempotency-Key`; show the returned credential only to its owner. A campus admin scans/redeems it through `/pickups/redeem`. Repeated requests with the same key replay the original response; another key for an already redeemed credential is rejected.

### Restaurant, delivery and pickup examples

```http
POST /api/v1/core/drops/46e26b7f-58e6-5fcf-a1e0-1049a9b5c639/transition
Content-Type: application/json
Idempotency-Key: kitchen-start-001

{"action":"START_PREPARING","expectedVersion":10}
```

`MARK_READY` is the next restaurant action and uses the returned drop version. Kitchen updates return `{ drop, updatedOrderCount }`. Restaurant `GET /kitchen` returns actual scoped counts, meal quantities, pickup windows, settlement estimates and `DeliveryTrip[]`; the page `/restaurant` reads this API and posts these actions.

```http
POST /api/v1/core/trips/e6fa6df0-bb67-511b-976f-973f61dddfc8/dispatch
Content-Type: application/json
Idempotency-Key: admin-dispatch-001

{"expectedDropVersion":12}
```

Dispatch returns `{ drop, trip, updatedOrderCount, pickupEligibleCount }`; the trip becomes `DEPARTED` and drop becomes `HANDED_OVER`. Arrival uses `/trips/:id/arrive` with `{ "expectedDropVersion": 13, "actualCostPaise": 13000 }` or `{ "expectedDropVersion": 13, "actualCostPaise": null }` when the actual trip cost is unknown; arrival stores `actual_cost_paise` (or SQL `NULL`) and timestamp, sets the trip to `ARRIVED`, and moves its orders to `READY`. When `actualCostPaise` is `NULL`, `FinancialFacts` reports `completeCosts: false`, `provisional: true`, and `contributionPaise: null`.

`POST /orders/:id/pickup-credential` has no JSON body and requires `Idempotency-Key`. It returns `{ orderId, tripId, credential, expiresAt }`. The credential format is `<claimUUID>.<base64url-HMAC-SHA256(claimUUID, CAMPUS_DROPS_PICKUP_SECRET)>`. The raw credential is not written to the idempotency table: the record contains a claim ID and expiry; the persistent HMAC signing secret reproduces the same value on retry. It is stored in `pickup_claims` only as a SHA-256 hash. Early, invalid (`404`), expired (`410`), and already-redeemed (`409 CREDENTIAL_USED`) credentials are rejected exclusively by the backend.

`POST /pickups/redeem` accepts `{ "credential":"<opaque credential>" }` and an `Idempotency-Key`. Success returns `{ order, drop, tripId, redeemedAt }`. Claim consumption, `Order.status = "COLLECTED"`, order event and drop version/event update share one transaction. `POST /drops/:id/close-unclaimed` accepts `{ "expectedVersion": 14 }`, requires the pickup window to have ended and all trips to be arrived/closed, then records remaining meals as `UNCLAIMED` and the drop as `CLOSED_WITH_UNCLAIMED`.

## Errors, versions and retry behaviour

| HTTP | Error codes | Client behaviour |
|---|---|---|
| `401` | `AUTH_REQUIRED` | Create a local demo session or reauthenticate. |
| `403` | `ACCESS_DENIED` | Do not retry with the same role/scope. |
| `404` | `NOT_FOUND`, `INVALID_CREDENTIAL` | Resource is missing/hidden or credential signature is invalid. |
| `409` | `ALREADY_JOINED`, `FULL`, `CLOSED`, `STALE_VERSION`, `KEY_REUSED`, `INVALID_TRANSITION`, `TRIP_CAPACITY`, `NOT_READY`, `CREDENTIAL_USED` | Refresh authoritative reads. Only retry with the same key for the exact same request. |
| `410` | `CREDENTIAL_EXPIRED` | Ask the operator to resolve unclaimed meals; do not resubmit the expired token. |
| `422` | `INVALID_REQUEST`, `INVALID_TERMS`, `ABOVE_BUDGET`, `QUOTE_EXPIRED` | Correct the request or get a fresh quote. |
| `503` | `PAYMENT_FAILED`, `UNAVAILABLE` | Follow `retryable`; retain the same idempotency key and exact body for an ambiguous retry. |

Idempotency keys are scoped by actor, operation and key. The request fingerprint is canonical JSON. A matching retry returns the stored logical response; a changed body with the same key gives `409 KEY_REUSED`. Failed transactions do not consume the key. Quote, join, cancellation, restaurant transition, trip dispatch/arrival, credential issuance, redemption and unclaimed closure use idempotency keys. Budget and demo-clock writes use optimistic expected versions. Drop versions advance on reservations, cancellation, prep/ready, dispatch/arrival, pickup redemption and closure. Order versions advance on state changes. Stale expected versions return `409 STALE_VERSION`.

## Deterministic demo time

The shared `demo_state` seed is `2026-12-21T18:45:00+05:30` (version 1). Seed cutoff is `19:30 IST`; pickup is `20:00–20:15 IST`. Quote expiry, cutoff handling, trip timestamps and pickup eligibility/expiry use this simulated clock. `POST /api/v1/core/demo/advance` only moves forward and requires `{ targetAt, expectedVersion }`; it is admin scoped. The envelope `serverTime`, session lifetime and local audit creation metadata use wall time. Restarting the app never resets the simulated clock.

## M3 shared interfaces and migration boundary

`src/server/core/ports.ts` defines:

- `CoreTransaction`: the branded adapter handle; callbacks must not retain it after completion.
- `DatabasePort<Tx>`: `read(work)` and `transaction(work)` over the one SQLite adapter.
- `AuthorizedSession` and `SessionAuthority`: server-derived identity, role/campus/branch, `requireSession`, `requireRole`, `requireCampus`, `requireBranch`, `createDemoSession` and `revokeSession`.
- `PublishApprovedDropPort<Tx>`: `publishApprovedDrop(tx, proposalId, revision, terms)`.
- `CorePort<Tx>`: reservations, menu/drop/order/kitchen reads, operational writes, scoped financial facts and activity reads.

M3 may use these helpers from `getCoreService()` and must keep proposal writes and publication in the same `core.database.transaction` callback. `publishApprovedDrop` checks active restaurant/campus partnership, active campus point, active branch meals and integer-paise terms. `source_proposal_id` is unique; same proposal/revision replays its drop and a different revision is stale.

For the dashboard, call `core.database.read(tx => core.readFinancialFacts(tx, actor, dropId))` and `core.database.read(tx => core.readActivity(tx, actor, campusId, cursor))`. `FinancialFacts` contains source `SIMULATED`, active/final/captured/collected counts, held/released/gross/refund, settlement/tax/support, per-trip estimated/actual costs, `completeCosts`, `provisional`, and `contributionPaise` (`null` whenever costs are incomplete). `readActivity` returns campus-scoped drop event IDs/types/times with an opaque cursor. `listDrops`, `getStaffDrop` and `listKitchen` provide the corresponding public drop, staff trip and restaurant read models. Meal Rescue attribution already exists through `orders.rescue_offer_id`, `rescue_offers` and join response `rescueOfferId`.

The core routes above are the shared operations surface. M3 should not add duplicate kitchen, trip, pickup or dispatch operations routes. Its remaining integration work is migration `002`, its admin dashboard/read model and its UI (`/api/v1/ops/proposals`, `/api/v1/ops/tickets`). `/restaurant` includes `OpsPanel` that posts directly to those M3 endpoints and truthfully surfaces HTTP `404`/`501` until M3 is merged.

### Exact M1 integration steps

1. Sync `develop` after PR merge and confirm `001_core.sql` checksum `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385`.
2. Update M1-owned `package.json` `"test"` script to `"node --test tests/*.test.mjs tests/core/*.test.mjs"` (left unstaged in M2 PR to respect ownership).
3. Add a local demo launcher calling `POST /api/v1/core/demo/session` (`credentials: "same-origin"`, `actorAlias: "STUDENT_01".."STUDENT_10"`) and `DELETE /api/v1/core/demo/session` for logout.
4. Replace static `fixtures/discovery.ts` on `/` with live `GET /api/v1/core/{me,menu,drops}`, adapting `Drop.items` via `DropPreviewAdapterInput` in `src/contracts/v1.ts` (note `DROP_001` is one multi-item drop, min/cap `10`).
5. Wire budget updates (`PATCH /api/v1/core/me/budget`), regular & drop/rescue quotes (`POST /api/v1/core/quotes`), explicit consent join (`POST /api/v1/core/drops/:id/join` with `Idempotency-Key`), orders (`/orders`, `/orders/:id`), cancellation, and pickup credential display (`POST /api/v1/core/orders/:id/pickup-credential`).
6. Verify student join `9/10` → `10/10 LOCKED` updates `/restaurant` immediately on refresh and persists across server restart.

### Exact M3 integration steps

1. Branch from `develop` after PR merge and add migration `002_*.sql` under `src/server/core/migrations/` referencing `drops(id)`, `restaurants(id)`, and `profiles(id)` — never modify `001_core.sql` or open a second SQLite file.
2. Implement `POST /api/v1/ops/proposals` and `POST /api/v1/ops/tickets` (consumed by `/restaurant`'s `OpsPanel`) plus approval endpoints calling `core.publishApprovedDrop(tx, proposalId, revision, terms)` inside `core.database.transaction`.
3. Reuse M2's `/trips/:id/dispatch`, `/trips/:id/arrive` (supporting nullable `actualCostPaise`), `/pickups/redeem`, `/drops/:id/close-unclaimed`, and `/demo/advance` (loopback demo mode only).
4. Render admin financial tiles from `core.readFinancialFacts`, showing **provisional** status whenever `facts.provisional === true` and never displaying `null` costs as `₹0`.

### Known limitations

- No ETA revision endpoint exists (`Drop.revisedEta` is nullable placeholder only; use M3 tickets for delay reports).
- No multi-trip creation/splitting endpoint or `POST /demo/reset` endpoint exists.
- No pickup-token rotation endpoint or explicit rescue-decline endpoint exists.
- No live push/Realtime channel yet (`/restaurant` uses explicit Refresh; polling/Realtime planned post-sprint).
- SQLite `node:sqlite` is a local single-host fallback; PostgreSQL/Supabase migration, RLS, real Auth, rate limiting, and Section 08 latency benchmarks are deferred.

## HTTP and database verification evidence

Final delivery verification checks:

| Command | Result |
|---|---|
| `npm test` *(with `tests/core/*.test.mjs`)* | Passed, **10/10** (`foundation` 3/3, `seed` 2/2, `workflow-integration` 5/5 including nullable `actualCostPaise` + provisional contribution + `failCapture` rollback + `min < cap` 3rd join) |
| `npm run lint` | Passed (exit `0`) |
| `npx tsc --noEmit` | Passed (exit `0`) |
| Isolated APFS temp-copy `next build` | Passed (exit `0`, compiled in `2.2s`, TypeScript `2.4s`, `15/15` static pages, all 20 API routes + `/` + `/restaurant`) |
| `node tests/core/http-acceptance.mjs` *(isolated temp copy & temp DB)* | Passed (exit `0`, including `actualCostPaise: null` arrival) |
| `shasum -a 256 src/server/core/migrations/001_core.sql` | `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385` (exact match) |

The HTTP harness demonstrated:

- Initial `DROP_001`: `OPEN`, 9/10, `98100` paise held, `0` captured.
- Tenth join: HTTP 200; duplicate same-key join: HTTP 200 and same persistent `ORDER_10`; final database `LOCKED`, 10/10, `109000` paise captured, 10 capture events, and `0` held; `drop_events` contains both `CONFIRMED|10` and `LOCKED|10`.
- Two-server final-seat reservation contention: one HTTP 200 and one HTTP 409; no extra reservation/capture.
- Restaurant `START_PREPARING` and `MARK_READY`: HTTP 200; invalid repeated state transition: 409 `INVALID_TRANSITION`.
- Restaurant dispatch attempt: 403. Trip over-capacity dispatch: 409 `TRIP_CAPACITY`; after capacity correction, dispatch and arrival: HTTP 200.
- Arrival with `actualCostPaise: null` on `test-ops-expiry-trip`: HTTP 200, SQLite stores `NULL`.
- Concurrent redemption across two production servers: one HTTP 200 and one HTTP 409 `CREDENTIAL_USED`; `orders.collected_at_ms` persisted (`1797863400000`).
- Invalid pickup token: HTTP 404; student scan attempt: HTTP 403; expired token: HTTP 410; wrong-campus admin operation: HTTP 404.
- Fulfilment order/drop and issued credential behavior persisted through server restarts; completed orders remain `COLLECTED` and expired unclaimed orders remain `UNCLAIMED`.
- Operations reconciliation: 3 captured meals = `32700` paise; settlement `23400`; trip forecast `12000`, recorded trip cost `13000`; collected count 3.

Latest temporary harness database (outside the repository):
`/var/folders/p1/7jb2qqps0g39f31ygzx7lhzh0000gn/T/campus-drops-m2-ijMnoL/core.sqlite`.

Direct SQLite query after the HTTP harness showed:

| Drop / Trip / Order | Status | Evidence |
|---|---|---|
| `DROP_001` (`drop_events`) | `LOCKED` (v10) | `CONFIRMED\|10` and `LOCKED\|10` present; 10 captured = `109000` paise |
| `test-ops-trip` (`delivery_trips`) | `ARRIVED` | `actual_cost_paise = 13000` |
| `test-ops-expiry-trip` (`delivery_trips`) | `ARRIVED` | `actual_cost_paise = NULL` |
| `test-ops-drop-order-01` (`orders`) | `COLLECTED` | `collected_at_ms = 1797863400000` |
| Existing demo DB (`~/.local/share/campus-drops-swiggy/core.sqlite`) | `OPEN` (v9) | Untouched |

The harness database contains only synthetic test records and stays outside Git. For a fresh run, build first, then run the HTTP harness; it makes a new temporary DB rather than resetting the configured development file.

> **Branch HEAD note:** The final delivery commit SHA pushed to `feature/restaurant-core` and its PR URL are reported in the `M2-FINAL-DELIVERY ACK` after committing (a file cannot contain the hash of the commit that creates it).
