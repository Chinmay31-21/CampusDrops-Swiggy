# Campus Drops — Implementation status

Team TriMomo | Swiggy Food for Thought Challenge 2.0

Status recorded on 21 December 2026. Implementation and verification evidence is from Phase 2.3 on 16 December 2026. The current source files and progress ledger were checked for this report.

## Product overview

Campus Drops is a proposed campus food delivery feature built around individual orders, affordable all-in prices and shared pickup. Budget Mode helps students find meals within their spending limits. Campus Drops groups demand for one meal, restaurant branch, pickup point and deadline. Meal Rescue will offer students a comparable lower-cost pickup option when regular checkout exceeds their budget.

## Current scope

The implemented interface is the student discovery preview at `/`. The overall product includes student, restaurant, delivery/pickup operator and business analytics interfaces. The shared database and role-specific flows are planned for subsequent phases.

| Area | Current status | Planned functionality |
|---|---|---|
| Student | Discovery preview implemented | Campus selection, saved budget, catalogue, cart, Meal Rescue, consent, reservation, order tracking and QR pickup |
| Restaurant / kitchen | Planned (Phases 4 and 7) | Committed meal quantities, cutoff, final quantity, preparation and readiness |
| Delivery / pickup operator | Planned (Phase 7) | Trip assignments, departure, arrival, QR verification and unclaimed meals |
| Business / analyst | Planned (Phase 8) | Reconciled revenue, estimated contribution, fulfilment cost, rescue funnel and refunds |
| Shared backend | Planned (Phases 3A, 3B and 4) | PostgreSQL, Supabase Auth, scoped access, transactional reservations, payment simulation, jobs and realtime updates |

## Completed work

| Phase | Status | Deliverable |
|---|---|---|
| 1 — Product and design | Reviewed | Product contract, technical architecture, 23-table PostgreSQL blueprint and prototype economics documented in `CAMPUS_DROPS.md` |
| 2.1 — Repository | Reported complete | Existing repository retained on `develop`, tracking `origin/develop` |
| 2.2 — Starter verification | Verified | Dependencies, lint, production build and homepage smoke test checked |
| 2.3 — Application foundation | Implemented and verified | Responsive student discovery, synthetic meal fixtures, budget filters, reusable UI and automated helper tests |

### Student interface

- Swiggy-inspired warm orange, white and peach design with Team TriMomo identification.
- Campus and pickup location, fixed dinner window, vegetarian indicators, meal names, kitchen names and portion sizes.
- Four synthetic meals with locally stored generated WebP food images and an original campus illustration.
- Interactive budget chips and meal or restaurant search.
- Empty state with edit-budget focus recovery and clear-search action when applicable.
- All-in INR pricing, confirmation-threshold progress, capacity and pickup times in IST.
- Responsive cards verified at 320, 390, 768 and 1,440 px.

### Sample interactions

| Budget selection | Expected result |
|---|---|
| ₹90 | No eligible meals |
| ₹99 | Veg Kathi Rolls |
| ₹110 | Rolls, Paneer Rice Bowl and Veg Dum Biryani |
| Any price | All four meals, including Steamed Veg Momos at ₹110.01 |

Search for `Paneer` to see the ₹109 Paneer Rice Bowl. The ₹110 limit includes exactly ₹110 and excludes ₹110.01. Budget and search filters apply together. Refresh restores the initial ₹110 budget.

## Implementation files

| Path | Responsibility |
|---|---|
| `src/app/(student)/page.tsx` | Student home route and campus header |
| `src/app/(student)/student.css` | Responsive student layout and card styling |
| `src/app/globals.css` | Shared design tokens and focus styles |
| `src/app/layout.tsx` | Application metadata and root layout |
| `src/modules/drops/Discovery.tsx` | Interactive discovery, search, budget and empty state |
| `src/modules/drops/types.ts` | Typed drop preview data contract |
| `src/components/ui/Price.tsx` | Reusable INR price display |
| `src/components/ui/DropStatus.tsx` | Confirmation progress and capacity display |
| `src/components/ui/Icon.tsx` | Shared icon component |
| `src/lib/money.ts` | Integer paise formatting and inclusive budget comparison |
| `src/lib/time.ts` | Asia/Kolkata time formatting |
| `fixtures/discovery.ts` | Synthetic dinner catalogue |
| `tests/foundation.test.mjs` | Unit tests for budget, money and time |
| `public/meals/` | Four generated WebP images and asset provenance |
| `public/campus.svg` | Campus illustration |
| `eslint.config.mjs`, `tsconfig.json` | Exclusion of the retained historical starter directory |
| `package.json` | Test and typecheck scripts |
| `README.md`, `AGENTS.md`, `CAMPUS_DROPS.md` | Setup instructions, agent guidance and phase ledger |

## Architecture and engineering decisions

```mermaid
flowchart TD
    A[Synthetic discovery fixture] --> B[Next.js student page]
    B --> C[Interactive discovery component]
    C --> D[Budget and search filters]
    D --> E[Meal cards, price and progress]
```

- Integer paise preserves exact monetary comparisons.
- Typed preview data allows a future server service to supply the same display fields.
- In-memory filtering gives immediate feedback without network requests during discovery.
- Reusable price and status components support a consistent interface across future pages.
- System fonts and local WebP assets avoid third-party asset requests.
- The generated Next.js and Tailwind configuration and existing lockfile are retained. The historical starter directory remains excluded from lint and typechecking.

## Verification evidence

Recorded on 16 December 2026 using Windows, Node.js 24.2.0, npm 11.19.1, Next.js 16.5.2, React 19.3.1, Tailwind CSS 4.3.3 and TypeScript 5.9.3.

| Check | Result |
|---|---|
| `npm list --depth=0` | Passed |
| `npm run lint` | Passed after excluding historical generated starter files |
| `npm run typecheck` | Passed |
| `npm test` | 3/3 passed |
| `npm run build` | Passed |
| GET `/` | HTTP 200 |
| Chrome responsive checks | Passed at 320, 390, 768 and 1440 px |
| Chrome interactions | Budget counts, search, image loading and empty-state focus passed |

The build reported a harmless warning about an ignored lockfile outside the repository. Formal latency benchmarks, database concurrency and role-isolation tests are pending.

## Run locally

Use the repository root. On a fresh checkout, install locked dependencies with `npm ci`. Start the existing application with the following command.

```powershell
npm run dev
```

Open [localhost:3000](http://localhost:3000).

To reproduce the automated checks, run:

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

## Remaining phases

1. Phase 3A — PostgreSQL database schema, role permissions, indexes and synthetic seeds.
2. Phase 3B — Transactional reservations, cutoff processing, payment simulation, concurrency and pickup credentials.
3. Phase 4 — Authenticated API and first integrated student-to-kitchen flow.
4. Phase 5 — Complete student discovery and cart.
5. Phase 6 — Meal Rescue, ordering, tracking and failure recovery.
6. Phase 7 — Kitchen and operator interfaces, delivery trips and pickup verification.
7. Phase 8 — Business analytics dashboard with reconciled economics.
8. Phase 9 — Authorised food discovery integration and offline operation.
9. Phase 10 — End-to-end, accessibility, performance and resilience verification.
10. Phase 11 — Private leadership walkthrough and presentation.

The next implementation phase is 3A, subject to review. The current prototype uses synthetic restaurants, prices, participation counts and pickup terms. Authentication, real reservations, saved preferences, database persistence, payments and delivery remain pending. The full specifications and decision ledger are maintained in [CAMPUS_DROPS.md](CAMPUS_DROPS.md).
