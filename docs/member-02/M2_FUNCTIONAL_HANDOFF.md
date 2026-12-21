# M2 functional integration handoff

This file carries the canonical interface and local setup for M1 and M3. The canonical source is [`src/contracts/v1.ts`](../../src/contracts/v1.ts); this document does not define a second contract.

## M2 state

- Branch: `feature/restaurant-core`
- Base: `66b46b9ecba5d9698c280dd365bd8ec67f8801df06129e2ea3fb08d8142cd8cb`
- Accepted contract and fixture commit: `377390845806908ab2cbed4a9ab73c80ad7bdb769d65ebf186179c978b9f2a80` (`Define contracts`)
- Database: one Node `node:sqlite` database at `${XDG_DATA_HOME:-~/.local/share}/campus-drops-swiggy/core.sqlite`, override with `CAMPUS_DROPS_DB_PATH`. Do not put the file inside the repository.
- Node runtime: Node 24.22.0, with the built-in `node:sqlite` module. No package or lockfile change is required.
- All orders, payment states, fulfilment and trip costs are synthetic local records.

## Canonical HTTP contract

Every successful response is `{ requestId, serverTime, data }`. Failures are `{ requestId, error: { code, message, retryable } }`. Responses set `Cache-Control: no-store`; session and role scope come from the opaque `campus_drops_demo_session` HttpOnly, SameSite=Lax cookie.

| Method | Path | Role scope | Response `data` |
|---|---|---|---|
| `POST` | `/api/v1/core/demo/session` | Loopback only, `ENABLE_DEMO_SESSIONS=1` | `{ session, expiresAt }`; cookie is set in `Set-Cookie` |
| `GET` | `/api/v1/core/me` | Any valid role | `Session` |
| `PATCH` | `/api/v1/core/me/budget` | Student | `{ budgetPaise, preferenceVersion }` |
| `GET` | `/api/v1/core/menu` | Authenticated campus or branch scope | `MenuMeal[]` |
| `GET` | `/api/v1/core/drops` | Authenticated campus or branch scope | `Drop[]` |
| `GET` | `/api/v1/core/drops/:id` | Authenticated campus or branch scope | `Drop` |
| `POST` | `/api/v1/core/quotes` | Student | `Quote` |
| `POST` | `/api/v1/core/drops/:id/join` | Student | `Joined` (`{ order, drop }`) |
| `GET` | `/api/v1/core/orders` | Student, own orders | `Order[]` |
| `GET` | `/api/v1/core/orders/:id` | Student, owner only | `Order` |
| `POST` | `/api/v1/core/orders/:id/cancel` | Student, owner and cancellable hold | `Order` |
| `GET` | `/api/v1/core/kitchen` | Restaurant, assigned branch only | `KitchenRecord[]` |
| `POST` | `/api/v1/core/demo/advance` | Admin | `{ serviceTime, version, closedDropIds }` |

Mutations that can replay use an `Idempotency-Key` header. Cookie-authenticated mutations enforce same origin when an `Origin` header is supplied. A drop or order outside a student’s campus/ownership returns `404` to avoid exposing whether it exists.

### Exact quote and join payloads

```http
POST /api/v1/core/quotes
Content-Type: application/json
Idempotency-Key: student10-drop001-quote-v1

{"kind":"DROP","dropId":"46e26b7f-58e6-5fcf-a1e0-1049a9b5c639","itemId":"1728026d-eb1f-5bf3-a19d-1534e0ce05dc"}
```

The response `data` is `Quote` with `kind: "DROP"`, `totalPaise: 10900`, the current `termsVersion`, and an ISO `expiresAt`.

```http
POST /api/v1/core/drops/46e26b7f-58e6-5fcf-a1e0-1049a9b5c639/join
Content-Type: application/json
Idempotency-Key: student10-drop001-join-v1

{"quoteId":"<quote.quoteId>","itemId":"1728026d-eb1f-5bf3-a19d-1534e0ce05dc","acceptedTermsVersion":"<quote.termsVersion>"}
```

`data` is exactly:

```ts
interface Joined {
  order: {
    id: string;
    dropId: string;
    itemId: string;
    quoteId: string;
    amountPaise: number;
    orderStatus: "CONFIRMED";
    paymentStatus: "CAPTURED";
    version: number;
    pickupEligible: boolean;
    reservedAt: string;
    confirmedAt: string | null;
  };
  drop: Drop; // 10/10, LOCKED for the accepted DROP_001 seed
}
```

The accepted deterministic tenth order ID is `2048f8bb-37c6-5c40-85df-b95e040d582c` (`DEMO_ID_MAP.ORDER_10`). Repeating the exact key and body returns the stored `Joined`. Reusing a key with different content is `409 KEY_REUSED`; a different key for the same student/drop is `409 ALREADY_JOINED`.

## M1 launcher integration

The launcher sends this request from the local browser:

```js
await fetch("/api/v1/core/demo/session", {
  method: "POST",
  credentials: "same-origin",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ actorAlias: "STUDENT_10" }),
});
```

Use one of the `DEMO_ACTOR_ALIASES` in `src/contracts/v1.ts`. The server looks up role, profile, campus and branch from `demo_principals`; the request cannot assign a role or campus. The browser should not read, store or send the cookie value itself. Keep role-switching and session creation disabled unless `ENABLE_DEMO_SESSIONS=1` and the request host is loopback.

## M3 transaction and read interface

`src/server/core/ports.ts` is the shared boundary. M2’s `CampusDropsCore` implements `CorePort<SqliteTransaction>` and `PublishApprovedDropPort<SqliteTransaction>`. M3 can import `getCoreService()` from `@/server/core/service` and compose its writes with M2 in the same callback:

```ts
const core = getCoreService();
return core.database.transaction(async tx => {
  // M3 writes/updates its approved proposal rows using this same tx.
  return core.publishApprovedDrop(tx, proposalId, revision, {
    branchId, campusId, pointId, minimum, capacity,
    cutoffAt, pickupStartAt, pickupEndAt,
    items: [{ mealId, portion, customerPaise, settlementPaise }],
  });
});
```

`publishApprovedDrop` is idempotent by unique `drops.source_proposal_id`; a matching revision returns its existing drop, and a different revision is rejected as stale. It validates the active restaurant/campus partnership, active point and menu items, terms and integer-paise prices before writing the drop and its items.

For dashboard facts, M3 opens a scoped read transaction and passes that transaction and a server-authorized session:

```ts
const actor = await core.sessions.requireSession(request);
const facts = await core.database.read(tx => core.readFinancialFacts(tx, actor, dropId));
const page = await core.database.read(tx => core.readActivity(tx, actor, campusId, cursor));
```

`readFinancialFacts` requires an active ADMIN assignment for the requested campus and returns `FinancialFacts`: source label `SIMULATED`, active/final/captured/collected counts, held/released/gross/refund paise, settlement/tax/support paise, trip estimate/actual and whether recorded costs are complete. Capture totals use payment events once; order settlement totals are aggregated separately. `readActivity` validates the same active campus grant and uses an opaque `(occurredAtMs,eventId)` cursor, so events with equal timestamps are not skipped. Do not send raw payment/order rows to clients.

M3 migration `002` should depend on `001_core.sql` in `src/server/core/migrations/`. The core migration intentionally gives `drops.source_proposal_id` a unique constraint without an FK to M3’s later proposal table; the M3 proposal can reference `drops(id)`. This avoids a circular migration dependency while both rows can still commit in one `DatabasePort.transaction`.

## Local setup and repeatable checks

From the repository root with Node 24.22.0:

```sh
npm ci
export CAMPUS_DROPS_DB_PATH="$HOME/.local/share/campus-drops-swiggy/core.sqlite"
export ENABLE_DEMO_SESSIONS=1
node scripts/core-db.mjs init
npm run dev
```

`init` applies checksummed ordered migrations and performs insert-only synthetic seeding. It prints the path, applied migration hashes, and current `DROP_001` state. Startup runs the same idempotent migration/seed check, so a server restart keeps sessions, reservations, capture events and orders. Never use a reset command against this file; the test harness creates its own temporary database.

For production-mode multi-process acceptance, build then run:

```sh
npm run build
node tests/core/http-acceptance.mjs
```

The harness creates one temporary SQLite file outside the repository and starts two production Next servers against it. It checks `9/10`, `98100` held, zero captured; invalid and unauthenticated sessions; cross-campus and cross-owner denial; restaurant/admin reads; a two-process final-seat race; tenth join and duplicate replay; capture-event totals; cancellation and release; cutoff expiry and `87200` release; and persistence across a server restart. It prints the temporary DB path for direct inspection.

## Integration dependencies

- M1 launcher must call `/api/v1/core/demo/session` and retain the browser cookie, then adapt `Drop.items[0]` through `DropPreviewAdapterInput` without changing `src/modules/drops/types.ts` or student-owned files.
- M1 must use `QuotePostBody`, `JoinPostBody`, `Order`, `ApiSuccess<T>` and the route constants from the canonical contract. The local cookie only works when demo session creation is enabled.
- M3 must build migration `002` on the table and transaction contract above, and use `CorePort` reads/`publishApprovedDrop` inside the provided callback. It must not open a second database or commit around the callback.
- No dependency changes were made; package config and the lockfile remain owned by M1 and unchanged.

The current M1 `DropPreview` field mapping is: `id = drop.id`, `name = item.name`, `kitchen = drop.restaurant`, `portion = item.portion`, `image = item.image`, `totalPaise = item.dropTotalPaise`, `joined = drop.activeCount`, `minimum = drop.minimum`, `capacity = drop.capacity`, `cutoff = drop.cutoffAt`, `pickupStart = drop.pickupStartAt`, and `pickupEnd = drop.pickupEndAt`. A multi-item drop yields one preview per item while sharing the same capacity/progress fields.
