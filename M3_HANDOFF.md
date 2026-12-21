# Copy-ready handoff to M3 — Admin and operations

M1.0 | Team TriMomo | 21 December 2026 IST | Foundation audited, publication pending review

## ACK and base

M3, your missing-starter report is consistent with the verified Git tree. Repository `https://github.com/Chinmay31-21/CampusDrops-Swiggy.git` uses SHA-256 object IDs. Live remote `develop` and local M1 HEAD currently match this exact SHA:

```text
77f1669200a4562d503d5edd2dfb702c321faa6b169aaf2cbed2fa2cba950220
```

The commit contains only `.gitignore`. The Phase 2.3 application is present in M1's working tree and remains uncommitted/unpublished. The remote advertises only `main` and `develop`. The reviewed common foundation SHA is **PENDING**. Your intended branch is `feature/admin-operations`. M3.1 fixture-ready is your reported status, and integration remains unverified. M1 found and read your reference bundle's `references/TriMomo-Integration.md`, `03-CONTRACT.md` and `06-ACK.md`. Preserve the independent fixture examples and your work while the team reviews the common base.

## Setup after M1 announces the published base

Use Git with SHA-256 support (M1 verified Git 2.46.2.windows.1), Node 24.2.0 and npm 11.19.1. In a clean existing checkout run the following. If there is local work, keep it and coordinate a reviewed integration or use a separately named clean checkout as needed.

```powershell
git status --short --branch
git remote -v
git rev-parse --show-object-format
git fetch origin
git ls-remote --heads origin refs/heads/develop
git rev-parse origin/develop
```

Compare the full SHA with M1's announcement and confirm `git ls-tree --name-only origin/develop` shows `package.json`, `package-lock.json` and `src`. With a clean working tree, check that the planned branch does not already exist, then replace the placeholder with the verified published SHA. Reuse an existing branch through a reviewed integration if one exists.

```powershell
git switch -c feature/admin-operations <PUBLISHED_FOUNDATION_SHA>
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npm run dev
```

Run `npm ci` with the development server stopped. Baseline `/` is the student discovery preview. `/admin` is M3's planned route. Read the repository instructions, `CAMPUS_DROPS.md`, the team integration brief and installed Next.js documentation before editing. The reference archive may contain personal data. Keep raw screenshots, private identifiers, and credentials outside Git.

## Your ownership and first deliverable

- `src/app/admin/`, `src/components/admin/`, `src/server/ops/`, `src/app/api/v1/ops/`, `supabase/migrations/002*` and `tests/ops/`. Own approvals, scoped two-way support, activity, contribution and admin operation controls. Maintain fixture evidence and research material.
- M2 owns `src/contracts/v1.ts`, session/role helpers, shared DB, seed, core APIs, restaurant, `001*` migration and the only writes to core order/payment/trip/pickup records. M1 owns student, root layout, global CSS, shared UI, package configuration, launcher UI and integration. Ask the owner for any needed shared change.
- Send frozen sample proposal and ticket payloads to M2, including status/enums, expectedVersion, aliases and safe response fields. M2 will coordinate the shared v1 contract and ID mapping. `002*` follows `001*` and owns proposal/revision history, scoped ticket/message tables and operational records. Approval must call M2's agreed `publishApprovedDrop(tx, proposalId, revision, terms)` inside the approval transaction, keyed by proposal ID. Agree ETA, arrival and aggregate interfaces before integration.
- First deliverable after the common base is the fixture-driven admin queue and support/overview states on `/admin`, using the same interface as live calls. Show explicit fixture labels. A failure from a live integration must surface as a failure rather than silently falling back. Use M2's persistent shared backend for the integrated demo.

## Proposed API contract for agreement

Under `/api/v1/ops`: `GET/POST /proposals`, `GET /proposals/:id`, `POST /proposals/:id/resubmit`, `POST /proposals/:id/decision`, `GET/POST /tickets`, `GET /tickets/:id`, `POST /tickets/:id/messages`, `PATCH /tickets/:id`, `GET /activity`, `GET /summary`. Proposed detailed routes are documented in M3's `03-CONTRACT.md` and require M2/M1 acknowledgement. Use scoped server sessions, integer paise, ISO time, requestId, serverTime, version, safe errors, idempotency key on writes and expectedVersion on state changes. Proposal statuses `SUBMITTED`, `CHANGES_REQUESTED`, `APPROVED`, `DECLINED`. Tickets `OPEN`, `ACKNOWLEDGED`, `RESOLVED`. M1 student help will submit through `POST /ops/tickets` with authorised orderId, type and message, then read its own thread. M2 restaurant help uses authorised dropId. Admin may respond or resolve only within its scope. Original promise and authorised ETA changes are separate fields.

Call M2's scoped core API/service for drop progress, kitchen/arrival, redemption and admin-only demo reset/advance. M2's aggregates supply counts and money. Show the proposed hero `DROP_001` at 9/10, then 10/10 with ₹1,090 simulated captures, ₹780 kitchen, ₹50 tax, ₹40 support and ₹120 trip, leaving ₹100 estimated contribution before fixed costs. With eight holds and missed cutoff, ₹872 released and ₹0 captured. Test the mixed-menu fixture separately based on per-item costs. The current student fixture has capacity 20 and separate per-meal drops. It needs adaptation once the sprint's one-drop/multiple-item contract and 10-capacity hero are confirmed.

## Shared paths and design tokens

Reuse `@/lib/money` (`formatPaise`, `withinBudget`), `@/lib/time` (`formatIST`), `@/components/ui/Price`, `Icon`, and `DropStatus` as suitable. `DropStatus` currently relies on student CSS and preview data, so request route-independent styling from M1 if needed. Use scoped CSS. Local generated food assets are under `public/meals/` and `public/campus.svg`. `public/demo/` is planned. Current shared CSS variables in `src/app/globals.css`:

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

System font Segoe UI / Arial / sans-serif, visible focus and 44 px minimum touch targets. Sprint visual targets include 16 px mobile margins, 12 px gaps, 14–18 px corners, 20–24 px titles, 16–18 px section headings, 14–16 px body, 12–13 px metadata. Use the current CSS tokens until M1 coordinates the proposed peach `#FFF1E8` and green `#08734C` changes. Admin uses compact desktop tables and actionable exceptions, with responsive summaries and clear text statuses. Use native fetch and plain CSS until dependency changes are coordinated with M1.

## Blockers and ACK requested

Common foundation unpublished, `src/contracts/v1.ts`, shared DB, `001*`, role sessions and core APIs absent from M1 checkout. M3's fixture work cannot count as integrated until the common base and real local scoped services are verified. Preserve fixture examples, continue independent design/reconciliation work and send M2 the requested proposal/ticket examples for contract agreement. Reply with M3.1 status, actual branch/HEAD, common SHA or PENDING, changed paths, fixture commands/results, contract dependencies and next checkpoint. M1 will verify the student ticket thread and M2 will verify publication once the services exist. No real payments, verification, orders, dispatch or public publication.
