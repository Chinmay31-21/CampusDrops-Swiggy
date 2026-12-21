import { headers } from "next/headers";
import { formatPaise } from "@/lib/money";
import { CoreError } from "@/server/core/errors";
import { getCoreService } from "@/server/core/service";

export const instant = false;

export default async function RestaurantPage() {
  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie") ?? "";
  const core = getCoreService();
  let records: Awaited<ReturnType<typeof core.listKitchen>> = [];
  let errorMessage: string | null = null;
  try {
    const request = new Request("http://localhost/restaurant", { headers: { cookie } });
    const actor = await core.sessions.requireSession(request);
    records = await core.listKitchen(actor);
  } catch (error) {
    errorMessage = error instanceof CoreError && error.code === "ACCESS_DENIED"
      ? "This session does not have an active restaurant role."
      : "Create a local RESTAURANT_01 demo session, then refresh this page.";
  }
  if (errorMessage) {
    return (
      <main className="mx-auto min-h-screen max-w-3xl px-4 py-12 sm:px-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-[var(--orange)]">Campus Drops · local simulation</p>
        <h1 className="mt-2 text-3xl font-bold">Restaurant kitchen</h1>
        <p className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">{errorMessage}</p>
        <p className="mt-4 text-sm text-[var(--muted)]">See the M2 SQLite setup guide for the local demo session request.</p>
      </main>
    );
  }

  return (
    <main className="mx-auto min-h-screen max-w-5xl px-4 py-8 sm:px-6">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-[var(--orange)]">Campus Drops · local simulation</p>
          <h1 className="mt-2 text-3xl font-bold">Restaurant kitchen</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">Live reads from the shared persistent core database.</p>
        </div>
        <span className="rounded-full bg-[var(--surface)] px-4 py-2 text-sm">RESTAURANT role</span>
      </header>
      {records.length === 0 ? (
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
          <h2 className="text-lg font-semibold">No campus drops</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">This branch has no published drops in its authorised campus scope.</p>
        </section>
      ) : (
        <div className="space-y-5">
          {records.map(record => (
            <article key={record.drop.id} className="rounded-2xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-sm text-[var(--muted)]">{record.drop.gate} · cutoff {formatIst(record.drop.cutoffAt)}</p>
                  <h2 className="mt-1 text-xl font-semibold">{record.drop.restaurant}</h2>
                  <p className="mt-1 text-sm">Drop {record.drop.id}</p>
                </div>
                <span className="rounded-full bg-[var(--peach)] px-3 py-1.5 text-sm font-semibold text-[var(--accent)]">
                  {record.drop.status}
                </span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Metric label="Reservations" value={`${record.drop.activeCount} / ${record.drop.capacity}`} />
                <Metric label="Minimum" value={`${record.drop.minimum} meals`} />
                <Metric label="Collected" value={String(record.collectedCount)} />
                <Metric label="Estimated settlement" value={formatPaise(record.estimatedSettlementPaise)} />
              </div>
              <div className="mt-5 overflow-hidden rounded-xl border border-[var(--line)]">
                <div className="grid grid-cols-[1fr_auto_auto] gap-4 bg-[var(--surface)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                  <span>Meal</span><span>Quantity</span><span>Settlement / meal</span>
                </div>
                {record.quantities.map(quantity => {
                  const item = record.drop.items.find(candidate => candidate.id === quantity.itemId);
                  return (
                    <div key={quantity.itemId} className="grid grid-cols-[1fr_auto_auto] gap-4 border-t border-[var(--line)] px-4 py-3 text-sm">
                      <span>{item?.name ?? "Drop item"}</span>
                      <strong>{quantity.count}</strong>
                      <span>{formatPaise(quantity.settlementPaise)}</span>
                    </div>
                  );
                })}
              </div>
              <p className="mt-4 text-sm text-[var(--muted)]">
                {record.drop.status === "OPEN" || record.drop.status === "CONFIRMED"
                  ? "Preparation stays off until the drop locks and its final quantity is recorded."
                  : "Quantity is locked for this simulated batch. No real fulfilment is triggered."}
              </p>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-[var(--surface)] p-3">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="mt-1 font-semibold">{value}</p>
    </div>
  );
}

function formatIst(instant: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(instant));
}
