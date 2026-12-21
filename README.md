# Campus Drops

**Order individually. Save collectively.** Team TriMomo's private prototype for the Swiggy Food for Thought Challenge 2.0.

Phase 2.3 is a student discovery preview. Meals, restaurants, campus, pickup, prices and progress are synthetic. No accounts, orders, payments, dispatch or database are connected.

## Getting Started

Use the repository root beside package-lock.json. Verified on Windows with Node 24.2.0 and npm 11.19.1. On a fresh checkout, run `npm ci` before starting the server. Stop any server using the installation before reinstalling.

```powershell
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Review the preview

- At ₹110, expect three meals including the ₹109 Paneer Rice Bowl and the ₹110 biryani. Prices include mandatory charges. Any price also shows ₹110.01.
- Choose ₹99 for just the rolls. Choose ₹90 to see the empty state. Edit budget returns focus to the selected limit.
- Search by meal or kitchen. Search and budget apply together. Refresh restores the initial ₹110 example.
- The bar shows progress toward the kitchen minimum. Capacity is a separate limit. Dinner is the sole sample window, with times in IST.

## Checks

```powershell
npm test
npm run lint
npm run typecheck
npm run build
```

Tests use Node's built-in TypeScript support. For a production preview after building, run `npm run start -- -p 3001` and open [localhost:3001](http://localhost:3001).

## Structure

The Next.js App Router page in `src/app/(student)` passes typed previews from `fixtures/discovery.ts` to `src/modules/drops/Discovery.tsx`. The browser filters these in memory. A future server service can supply the same preview fields. Keep authoritative eligibility and prices on the server when ordering is added.

Shared UI lives in `src/components/ui`. Pure paise and Asia/Kolkata helpers live in `src/lib`. Local food images and their generation prompt are in `public/meals`. The system font and local assets avoid third-party requests.

Read [CAMPUS_DROPS.md](CAMPUS_DROPS.md) for scope, architecture and the progress ledger. The ignored campusdrops-starter directory is historical and is excluded from lint and type checks.
