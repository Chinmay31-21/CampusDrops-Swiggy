# Copy-ready handoff to M2 — Restaurant and core

M1.0 | Team TriMomo | 21 December 2026 IST | Foundation audited, publication pending review

## ACK and base

M2, the repository is `https://github.com/Chinmay31-21/CampusDrops-Swiggy.git`. Git reports SHA-256 object format. The exact live remote `develop` SHA and M1's local HEAD are both:

```text
77f1669200a4562d503d5edd2dfb702c321faa6b169aaf2cbed2fa2cba950220
```

This commit contains only `.gitignore`. M1's Phase 2.3 application exists locally as 34 untracked files and one modified tracked file at the time of audit. The common foundation commit is **PENDING**. The remote advertises only `main` and `develop`. Your planned branch is `feature/restaurant-core`, and the common contract v1 is pending acceptance. Keep your existing independent fixtures and any local work intact. Your application branch must ultimately use the reviewed common foundation SHA that M1 will announce after publication.

## Setup after M1 announces the published base

Use Git with SHA-256 support (M1 verified Git 2.46.2.windows.1), Node 24.2.0 and npm 11.19.1. In a clean existing checkout, run the following after reviewing status. If your checkout contains work, preserve it and coordinate a reviewed integration or use a separately named clean checkout as needed.

```powershell
git status --short --branch
git remote -v
git rev-parse --show-object-format
git fetch origin
git ls-remote --heads origin refs/heads/develop
git rev-parse origin/develop
```

Compare the full SHA with the announcement. Confirm `git ls-tree --name-only origin/develop` includes `package.json`, `package-lock.json` and `src`. With a clean working tree and after checking that your feature branch does not already exist, branch from the exact published SHA, replacing the placeholder below. Reuse an existing branch through a reviewed integration instead of recreating it.

```powershell
git switch -c feature/restaurant-core <PUBLISHED_FOUNDATION_SHA>
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npm run dev
```

Run `npm ci` with the development server stopped. Open `http://localhost:3000/` for the baseline student preview. Coordinate package or dependency additions with M1, who owns package configuration. Read `AGENTS.md`, the installed Next.js guides in `node_modules/next/dist/docs/`, `CAMPUS_DROPS.md`, and the team integration brief before editing.

## Your ownership and first deliverable

- `src/contracts/v1.ts` (shared DTOs, enums, runtime agreement and response signatures), session and role helpers, shared persistent DB and transaction adapter, deterministic seed, `src/server/core/`, `src/app/api/v1/core/`, `src/app/restaurant/`, `src/components/restaurant/`, `supabase/migrations/001*`, and `tests/core/`.
- M1 owns `src/app/(student)/`, root layout, global CSS, shared UI, package configuration, launcher UI and integration. M3 owns `src/app/admin/`, `src/components/admin/`, `src/server/ops/`, `src/app/api/v1/ops/`, `supabase/migrations/002*`, and `tests/ops/`.
- First deliverable is a shared v1 contract, scoped synthetic session/read fixtures, shared DB interface and a kitchen read route that agrees with the student and admin fixture. Agree on IDs/aliases, enums, field names, role checks and seed clock with M1/M3 before contract-sensitive implementation.
- Confirm the transaction signature for M3's proposed `publishApprovedDrop(tx, proposalId, revision, terms)` and the scoped read model for summary, financial aggregates, ETA, activity and order/branch validation. Publication must be idempotent and part of the approval transaction. M2 alone writes order, payment, trip and pickup records. M3 owns proposals and tickets in `002*`, which must depend on the finalized `001*` schema.
- Prefer local Supabase PostgreSQL. If infrastructure is blocked for the agreed first hour, the integration brief permits the team to agree on a single persistent Node/SQLite fallback behind the same server interface. Confirm the choice with M1/M3. All operations are simulated and local.

## Proposed contract v1 for agreement

Use `/api/v1/core` for `GET /me`, `PATCH /me/budget`, `GET /drops`, `GET /drops/:id`, `POST /quotes`, `POST /drops/:id/join`, `GET /orders/:id`, `POST /orders/:id/cancel`, `GET /kitchen`, `POST /drops/:id/transition`, `POST /orders/:id/token`, `POST /pickups/redeem`, `POST /demo/reset` and `POST /demo/advance`. Agree on exact ETA and arrival transition names with M3. Session roles are `STUDENT`, `RESTAURANT`, `ADMIN`. Server derives user and campus/branch scope from verified synthetic sessions. Successful JSON includes `data`, `requestId`, `serverTime` and relevant version. Errors include code, message and retryable with appropriate status. Join uses quoteId, itemId, accepted terms and Idempotency-Key. Agree version checks, time and idempotency semantics before changes. Use integer paise, ISO instants with offsets, display IST, never grant permissions based on the URL or user-supplied role.

Sprint fixture target `DROP_001` (alias until M2 maps IDs), Campus Kitchen, Hostel Main Gate, cutoff 19:30 and pickup 20:00–20:15 IST, shared minimum and capacity 10, three eligible items. Nine paneer holds at ₹109 = ₹981 held and ₹0 captured, tenth captures ₹1,090 once, locks 10, remaining capacity 0. The earlier UI uses per-meal drops and capacity 20, so its `DropPreview` is display-only and needs an adapter after the new contract is accepted. Test an additional capacity > minimum case and eight-hold cutoff release of ₹872. Preserve distinct confirmation and lock timestamps. Simulate payments, orders, arrival and pickup, with no real fulfilment. The core interface must support one order per student per drop, unique capture, one confirmation, one active pickup credential and redemption, role isolation and last-slot races.

## Shared paths and design tokens

Use `@/lib/money` (`formatPaise`, `withinBudget`), `@/lib/time` (`formatIST`), `@/components/ui/Price`, `Icon`, and `DropStatus` where appropriate. `DropStatus` currently depends on student CSS and the existing preview type, so ask M1 to make shared status styles route-independent if needed. Avoid global selector collisions with the student stylesheet. `public/meals/` holds generated WebP images; `public/campus.svg` holds the campus illustration. `public/demo/` is planned. Root `src/app/globals.css` provides these current tokens:

| Variable | Value |
|---|---|
| `--background` | `#FFFFFF` |
| `--foreground` | `#202124` |
| `--orange` | `#FF5200` |
| `--accent` | `#C23B00` |
| `--muted` | `#60646C` |
| `--surface` | `#F7F7F8` |
| `--peach` | `#FFF3EC` |
| `--green` | `#137547` |
| `--line` | `#E6E6E8` |

System font Segoe UI / Arial / sans-serif, minimum 44 px touch targets. Integration brief proposes 16 px mobile margins, 12 px gaps, 14–18 px corners, 20–24 px titles, 16–18 px section headings, 14–16 px body, 12–13 px metadata and visible focus. Use the current CSS tokens until M1 coordinates any change to the proposed peach `#FFF1E8` and green `#08734C`. Kitchen prioritizes tablet-friendly queues and task states. Use scoped CSS and native fetch until dependency changes are agreed.

## Blockers and ACK requested

Remote foundation missing, contract v1 absent from M1 checkout, shared DB/001 migration and synthetic sessions absent. No peer integration or branch publication is verified. M3 is fixture-ready per their report. Supply the contract shape and first scoped read result to M1/M3 at the first checkpoint. Reply with your branch, actual HEAD, agreed foundation SHA (or PENDING), dirty files, contract version, migration filename, sample IDs, test commands/results and dependencies. M1 will verify the kitchen result when available.
