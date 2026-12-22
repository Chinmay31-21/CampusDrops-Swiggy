# M3 Final Delivery Handoff — Admin & Operations

**Team TriMomo · CampusDrops-Swiggy (Private)**

## Baseline & Compatibility
- **Branch:** `feature/admin-operations`
- **Approved `develop` base SHA:** `7e112f1a3f9ab40bdd58cba3c0af956a8e54e5e563ec494857a758cdf3714b1e`
- **M2 approved final commit SHA:** `bd4933ee426885344dd66950c4b700c04042dc744ecb9c741b945902541cdf86`
- **Canonical contract:** [`src/contracts/v1.ts`](../../src/contracts/v1.ts)
- **M2 handoff:** [`docs/member-02/M2-BACKEND-HANDOFF.md`](../member-02/M2-BACKEND-HANDOFF.md)
- **Runtime:** Node `v24.24.0`, npm `11.21.3`, built-in `node:sqlite` (single shared SQLite DB; no added npm dependencies)

## Migration Checksums
- `src/server/core/migrations/001_core.sql` (immutable, untouched):
  - LF-normalized SHA-256: `c0a568331d45e767d1574194807e85bb62755173b8013407c1514044e3abf385` (exact match with M2)
  - Raw Windows CRLF SHA-256: `8cbc1216d09034d6f254614328e847219309f293cf7842a2d4c7ecf88b06af97`
- `src/server/core/migrations/002_ops.sql` (M3-owned, `STRICT` tables, `ON DELETE RESTRICT`, references `001_core.sql`):
  - Tables: `ops_proposals`, `ops_proposal_items`, `ops_decisions`, `ops_tickets`, `ops_messages`, `ops_events`
  - Proposal revision integrity: `ops_proposal_items` PK `(proposal_id, revision, meal_id)`; `ops_decisions` `UNIQUE (proposal_id, revision)`; `ops_proposals.published_drop_id UNIQUE REFERENCES drops(id)`.
  - Ticket types include `SUPPORT` to match M2's `/restaurant` `OpsPanel.tsx` (`DELAY | SUPPORT`).

## Implemented & Integrated Features
- **Live Admin Dashboard (`/admin`):** Server-side `ADMIN` session verification via `getCoreService().sessions.requireSession`, shared SQLite reads via `getOpsService().getDashboardData`, explicit `Refresh`, error banners with zero silent fixture fallback.
- **Offline Fixture Preview (`/admin?mode=fixture`):** Available only when `NODE_ENV !== "production"`; preserves M3.1 `DROP_001` 9/10, ₹981 held, ₹0 captured, 5 scenarios.
- **Restaurant Proposal Approvals (`/api/v1/ops/proposals*`):** Submit (`RESTAURANT`), list/get (scoped), request changes/decline (reason required), resubmit (increments `revision` & `version`, retains prior revisions), approve via `core.publishApprovedDrop(tx, proposalId, revision, terms)` inside the shared `core.database.transaction` callback.
- **Student & Restaurant Support (`/api/v1/ops/tickets*`):** Separate queues (`orderId` for students, `dropId` for restaurants), cross-role access denied with `404`, `OPEN → ACKNOWLEDGED → RESOLVED` with required public resolution message and append-only `ops_messages`.
- **Merged Activity Timeline (`/api/v1/ops/activity`):** Combines M2 `core.readActivity` and M3 `ops_events`, deduplicated by event ID and sorted newest-first.
- **Financial Reporting (`/api/v1/ops/summary`):** Reconciles directly from M2's `FinancialFacts` including `provisional` and `contributionPaise`. Unknown trip costs stay SQL `NULL` (no `12000` default); contribution renders `Provisional (missing trip cost)` whenever incomplete. Negative contributions (e.g., two-trip −₹20) are formatted cleanly via `formatInr`.
- **Live Operations Controls (`LiveAdminConsole.tsx`):** Wired directly to M2's core endpoints:
  - `POST /api/v1/core/trips/:id/dispatch`
  - `POST /api/v1/core/trips/:id/arrive` (nullable `actualCostPaise` when blank)
  - `POST /api/v1/core/pickups/redeem` (single-use HMAC credential, never logged or placed in URL)
  - `POST /api/v1/core/drops/:id/close-unclaimed`

## Remaining Limitations (Explicit)
- **No ETA revision endpoint:** `Drop.revisedEta` is a nullable placeholder in M2 core. Kitchen delay reporting uses M3 `POST /api/v1/ops/tickets` (`type: "DELAY"`).
- **No live push/Realtime channel:** Uses explicit Refresh; versioned polling/Realtime deferred post-sprint.
- **Single-host local SQLite:** PostgreSQL/Supabase migration, RLS, real Auth, and latency benchmarks are deferred.
- **Pickup secret requirement:** `POST /api/v1/core/orders/:id/pickup-credential` and `/pickups/redeem` require `CAMPUS_DROPS_PICKUP_SECRET` (>= 32 bytes) in the local server environment.

## Local Verification Steps (Port 5050)
```powershell
$env:CAMPUS_DROPS_DB_PATH = "$env:LOCALAPPDATA\campus-drops-swiggy\core.sqlite"
$env:ENABLE_DEMO_SESSIONS = "1"
node scripts/core-db.mjs init
npm.cmd run dev -- --port 5050
```
Create an `ADMIN_01` session (`POST http://localhost:5050/api/v1/core/demo/session` with `{"actorAlias":"ADMIN_01"}`) and open `http://localhost:5050/admin`.
