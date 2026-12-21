"use client";

import { useCallback, useEffect, useState } from "react";
import type { ApiFailure, ApiSuccess, KitchenRecord, RestaurantDropAction } from "@/contracts/v1";
import { formatPaise } from "@/lib/money";

export default function KitchenDashboard() {
  const [records, setRecords] = useState<KitchenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setRecords(await fetchKitchen());
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kitchen data could not be reached. Check the local server and retry.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchKitchen().then(data => {
      if (active) setRecords(data);
    }).catch(cause => {
      if (active) setError(cause instanceof Error ? cause.message : "Kitchen data could not be reached. Check the local server and retry.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function transition(dropId: string, action: RestaurantDropAction, expectedVersion: number) {
    const operation = `${dropId}:${action}`;
    setPending(operation);
    setMessage(null);
    try {
      const response = await fetch(`/api/v1/core/drops/${encodeURIComponent(dropId)}/transition`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `kitchen-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({ action, expectedVersion }),
      });
      const body = await response.json() as ApiSuccess<{ updatedOrderCount: number }> | ApiFailure;
      if (!response.ok || "error" in body) {
        setMessage("error" in body ? `${body.error.code}: ${body.error.message}` : "Kitchen update failed.");
      } else {
        setMessage(`${body.data.updatedOrderCount} captured orders updated.`);
      }
    } catch {
      setMessage("Kitchen update failed. Refresh the drop before retrying.");
    } finally {
      setPending(null);
      await refresh();
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-6xl px-4 py-8 sm:px-6">
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b border-[var(--line)] pb-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-[var(--orange)]">Campus Drops · local simulation</p>
          <h1 className="mt-2 text-3xl font-bold">Restaurant kitchen</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">Scoped, live reads from the shared persistent core database.</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-[var(--surface)] px-4 py-2 text-sm">RESTAURANT role</span>
          <button type="button" onClick={() => { setLoading(true); void refresh(); }} disabled={loading} className="rounded-xl border border-[var(--line)] px-4 py-2 text-sm font-semibold disabled:opacity-50">
            Refresh
          </button>
        </div>
      </header>

      {message ? <p role="status" className="mb-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3 text-sm">{message}</p> : null}
      {error ? (
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
          <h2 className="text-lg font-semibold">Kitchen data unavailable</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">{error}</p>
          <p className="mt-2 text-sm text-[var(--muted)]">Create a local RESTAURANT_01 demo session, then refresh this page.</p>
        </section>
      ) : loading && records.length === 0 ? (
        <p role="status" className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">Loading kitchen data…</p>
      ) : records.length === 0 ? (
        <section className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6">
          <h2 className="text-lg font-semibold">No campus drops</h2>
          <p className="mt-2 text-sm text-[var(--muted)]">This branch has no published drops in its authorised campus scope.</p>
        </section>
      ) : (
        <div className="space-y-5">
          {records.map(record => {
            const action: RestaurantDropAction | null = record.drop.status === "LOCKED"
              ? "START_PREPARING"
              : record.drop.status === "PREPARING" ? "MARK_READY" : null;
            const operation = action ? `${record.drop.id}:${action}` : "";
            return (
              <article key={record.drop.id} className="rounded-2xl border border-[var(--line)] bg-white p-5 shadow-sm sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-sm text-[var(--muted)]">{record.drop.gate} · pickup {formatIst(record.drop.pickupStartAt)}–{formatIst(record.drop.pickupEndAt)}</p>
                    <h2 className="mt-1 text-xl font-semibold">{record.drop.restaurant}</h2>
                    <p className="mt-1 text-sm">Drop {record.drop.id}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="rounded-full bg-[var(--peach)] px-3 py-1.5 text-sm font-semibold text-[var(--accent)]">{record.drop.status}</span>
                    {action ? (
                      <button
                        type="button"
                        onClick={() => void transition(record.drop.id, action, record.drop.version)}
                        disabled={pending !== null}
                        className="min-h-10 rounded-xl bg-[var(--orange)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                      >
                        {pending === operation ? "Saving…" : action === "START_PREPARING" ? "Start preparation" : "Mark meals ready"}
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
                  <Metric label="Reservations" value={`${record.drop.activeCount} / ${record.drop.capacity}`} />
                  <Metric label="Confirmed" value={String(record.confirmedCount)} />
                  <Metric label="Preparing" value={String(record.preparingCount)} />
                  <Metric label="Ready" value={String(record.readyCount)} />
                  <Metric label="In transit" value={String(record.inTransitCount)} />
                  <Metric label="Pickup eligible" value={String(record.pickupEligibleCount)} />
                  <Metric label="Expected settlement" value={formatPaise(record.estimatedSettlementPaise)} />
                </div>
                <div className="mt-5 overflow-x-auto rounded-xl border border-[var(--line)]">
                  <div className="grid min-w-[28rem] grid-cols-[1fr_auto_auto] gap-4 bg-[var(--surface)] px-4 py-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                    <span>Meal</span><span>Quantity</span><span>Settlement / meal</span>
                  </div>
                  {record.quantities.map(quantity => {
                    const item = record.drop.items.find(candidate => candidate.id === quantity.itemId);
                    return (
                      <div key={quantity.itemId} className="grid min-w-[28rem] grid-cols-[1fr_auto_auto] gap-4 border-t border-[var(--line)] px-4 py-3 text-sm">
                        <span>{item?.name ?? "Drop item"}</span><strong>{quantity.count}</strong><span>{formatPaise(quantity.settlementPaise)}</span>
                      </div>
                    );
                  })}
                </div>
                {record.trips.length ? (
                  <div className="mt-4 space-y-2">
                    {record.trips.map(trip => (
                      <div key={trip.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 rounded-xl bg-[var(--surface)] px-4 py-3 text-sm">
                        <span>Trip {trip.tripNumber} · {trip.assignedCount}/{trip.capacity} meals · {trip.status}</span>
                        <span>Estimated {trip.estimatedCostPaise === null ? "pending" : formatPaise(trip.estimatedCostPaise)} · recorded {trip.actualCostPaise === null ? "pending" : formatPaise(trip.actualCostPaise)}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
                <p className="mt-4 text-sm text-[var(--muted)]">Preparation and pickup states are simulated. No external food order or delivery is triggered.</p>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-xl bg-[var(--surface)] p-3"><p className="text-xs text-[var(--muted)]">{label}</p><p className="mt-1 font-semibold">{value}</p></div>;
}

function formatIst(instant: string): string {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true }).format(new Date(instant));
}

async function fetchKitchen(): Promise<KitchenRecord[]> {
  const response = await fetch("/api/v1/core/kitchen", { cache: "no-store" });
  const body = await response.json() as ApiSuccess<KitchenRecord[]> | ApiFailure;
  if (!response.ok || "error" in body) {
    throw new Error("error" in body ? body.error.message : "Kitchen data could not be loaded.");
  }
  return body.data;
}
