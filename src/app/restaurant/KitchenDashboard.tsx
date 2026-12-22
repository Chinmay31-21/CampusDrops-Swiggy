"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { OpsPanel } from "@/components/restaurant/OpsPanel";
import {
  CORE_ROUTE_PATHS,
  DEMO_SESSION_API_V1,
  type ApiFailure,
  type ApiSuccess,
  type CreatedDemoSession,
  type DropState,
  type ErrorCode,
  type KitchenRecord,
  type MenuMeal,
  type RestaurantDropAction,
} from "@/contracts/v1";
import { formatPaise } from "@/lib/money";
import { formatIST } from "@/lib/time";
import "./restaurant.css";

type QueueFilter = "ALL" | "PENDING" | "ACTIVE" | "HANDOVER";

class KitchenFetchError extends Error {
  constructor(message: string, readonly code: ErrorCode | null = null) {
    super(message);
  }
}

export default function KitchenDashboard() {
  const [records, setRecords] = useState<KitchenRecord[]>([]);
  const [menu, setMenu] = useState<MenuMeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingSession, setCreatingSession] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [filter, setFilter] = useState<QueueFilter>("ALL");
  const [theme, setTheme] = useState<"auto" | "light" | "dark">("auto");
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<ErrorCode | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [kitchenData, menuData] = await Promise.all([fetchKitchen(), fetchMenu()]);
      setRecords(kitchenData);
      setMenu(menuData);
      setError(null);
      setErrorCode(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kitchen data could not be reached. Check the local server and retry.");
      setErrorCode(cause instanceof KitchenFetchError ? cause.code : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([fetchKitchen(), fetchMenu()]).then(([kitchenData, menuData]) => {
      if (active) {
        setRecords(kitchenData);
        setMenu(menuData);
        setError(null);
        setErrorCode(null);
      }
    }).catch(cause => {
      if (active) {
        setError(cause instanceof Error ? cause.message : "Kitchen data could not be reached. Check the local server and retry.");
        setErrorCode(cause instanceof KitchenFetchError ? cause.code : null);
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, []);

  async function startDemoSession() {
    setCreatingSession(true);
    setMessage(null);
    try {
      const response = await fetch(DEMO_SESSION_API_V1, {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ actorAlias: "RESTAURANT_01" }),
      });
      const body = await response.json() as ApiSuccess<CreatedDemoSession> | ApiFailure;
      if (!response.ok || "error" in body) {
        const hint = "error" in body && body.error.code === "NOT_FOUND"
          ? " Restart the local server with ENABLE_DEMO_SESSIONS=1 on localhost and retry."
          : "";
        setMessage("error" in body ? `${body.error.code}: ${body.error.message}${hint}` : "Local demo session could not be created.");
        return;
      }
      setLoading(true);
      await refresh();
    } catch {
      setMessage("Local demo session request failed. Check the local server and retry.");
    } finally {
      setCreatingSession(false);
    }
  }

  async function signOutDemoSession() {
    setSigningOut(true);
    setMessage(null);
    try {
      const response = await fetch(DEMO_SESSION_API_V1, {
        method: "DELETE",
        credentials: "same-origin",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as ApiFailure | null;
        setMessage(body && "error" in body ? `${body.error.code}: ${body.error.message}` : "Could not sign out of the local demo session.");
        return;
      }
      setRecords([]);
      setMenu([]);
      setError("Create or select a local demo session first.");
      setErrorCode("AUTH_REQUIRED");
    } catch {
      setMessage("Could not sign out. Check the local server and retry.");
    } finally {
      setSigningOut(false);
    }
  }

  async function transition(dropId: string, action: RestaurantDropAction, expectedVersion: number) {
    const operation = `${dropId}:${action}`;
    setPending(operation);
    setMessage(null);
    try {
      const response = await fetch(CORE_ROUTE_PATHS.transitionDrop(dropId), {
        method: "POST",
        credentials: "same-origin",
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

  const overview = useMemo(() => {
    const pendingDrops = records.filter(r => r.drop.status === "OPEN").length;
    const confirmedOrLocked = records.filter(r => r.drop.status === "CONFIRMED" || r.drop.status === "LOCKED").length;
    const activePrep = records.filter(r => r.drop.status === "PREPARING" || r.drop.status === "READY").length;
    const handoverDone = records.filter(r => ["HANDED_OVER", "COMPLETE", "CLOSED_WITH_UNCLAIMED"].includes(r.drop.status)).length;
    const totalMeals = records.reduce((sum, r) => sum + r.drop.activeCount, 0);
    const totalSettlementPaise = records.reduce((sum, r) => sum + r.estimatedSettlementPaise, 0);
    return { pendingDrops, confirmedOrLocked, activePrep, handoverDone, totalMeals, totalSettlementPaise };
  }, [records]);

  const filteredRecords = useMemo(() => {
    if (filter === "PENDING") return records.filter(r => r.drop.status === "OPEN" || r.drop.status === "CONFIRMED");
    if (filter === "ACTIVE") return records.filter(r => r.drop.status === "LOCKED" || r.drop.status === "PREPARING" || r.drop.status === "READY");
    if (filter === "HANDOVER") return records.filter(r => ["HANDED_OVER", "COMPLETE", "CLOSED_WITH_UNCLAIMED", "EXPIRED", "CANCELLED"].includes(r.drop.status));
    return records;
  }, [records, filter]);

  function cycleTheme() {
    setTheme(current => (current === "auto" ? "dark" : current === "dark" ? "light" : "auto"));
  }

  const themeLabel = theme === "auto" ? "Theme: Auto" : theme === "dark" ? "Theme: Dark" : "Theme: Light";

  return (
    <div className="kitchen-shell" data-theme={theme === "auto" ? undefined : theme}>
      <header className="kitchen-header">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--k-accent)]">
              Campus Drops · Team TriMomo · Local simulation
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Restaurant kitchen</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="kitchen-pill kitchen-pill-neutral">RESTAURANT role</span>
            <button type="button" onClick={cycleTheme} className="kitchen-btn kitchen-btn-ghost">
              {themeLabel}
            </button>
            <button
              type="button"
              onClick={() => { setLoading(true); void refresh(); }}
              disabled={loading || signingOut || pending !== null}
              className="kitchen-btn kitchen-btn-ghost disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
            {!error && !loading ? (
              <button
                type="button"
                onClick={() => void signOutDemoSession()}
                disabled={signingOut || loading || pending !== null}
                className="kitchen-btn kitchen-btn-ghost disabled:opacity-50"
              >
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            ) : null}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {message ? (
          <p role="status" className="kitchen-surface px-4 py-3 text-sm font-medium">
            {message}
          </p>
        ) : null}

        {error ? (
          <section className="kitchen-card p-6 sm:p-8">
            <h2 className="text-lg font-bold">Kitchen data unavailable</h2>
            <p className="mt-2 text-sm text-[var(--k-muted)]">{error}</p>
            <p className="mt-2 text-sm text-[var(--k-muted)]">Create a local RESTAURANT_01 demo session, then refresh this page.</p>
            {errorCode === "AUTH_REQUIRED" || errorCode === "ACCESS_DENIED" ? (
              <button
                type="button"
                onClick={() => void startDemoSession()}
                disabled={creatingSession}
                className="kitchen-btn kitchen-btn-primary mt-5 disabled:opacity-50"
              >
                {creatingSession
                  ? "Starting session…"
                  : errorCode === "ACCESS_DENIED"
                    ? "Switch to local RESTAURANT_01 demo session"
                    : "Start local RESTAURANT_01 demo session"}
              </button>
            ) : null}
          </section>
        ) : loading && records.length === 0 ? (
          <p role="status" className="kitchen-card p-6 text-sm text-[var(--k-muted)]">
            Loading branch kitchen queue from the shared core database…
          </p>
        ) : (
          <>
            <section aria-label="Restaurant overview" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <OverviewTile label="Active drops" value={String(records.length)} />
              <OverviewTile label="Pending confirm" value={String(overview.pendingDrops)} />
              <OverviewTile label="Confirmed / locked" value={String(overview.confirmedOrLocked)} />
              <OverviewTile label="Preparing / ready" value={String(overview.activePrep)} />
              <OverviewTile label="Handover / done" value={String(overview.handoverDone)} />
              <OverviewTile label="Est. settlement" value={formatPaise(overview.totalSettlementPaise)} accent />
            </section>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div role="group" aria-label="Filter campus drops" className="flex flex-wrap gap-2">
                {([
                  ["ALL", `All (${records.length})`],
                  ["PENDING", `Pending (${records.filter(r => r.drop.status === "OPEN" || r.drop.status === "CONFIRMED").length})`],
                  ["ACTIVE", `Prep & ready (${records.filter(r => ["LOCKED", "PREPARING", "READY"].includes(r.drop.status)).length})`],
                  ["HANDOVER", `Handover & done (${records.filter(r => ["HANDED_OVER", "COMPLETE", "CLOSED_WITH_UNCLAIMED", "EXPIRED", "CANCELLED"].includes(r.drop.status)).length})`],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={filter === key}
                    onClick={() => setFilter(key)}
                    className="kitchen-btn kitchen-btn-ghost kitchen-tab"
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-sm text-[var(--k-muted)] tabular-nums">
                {overview.totalMeals} total committed meals · zero student PII shown
              </p>
            </div>

            {filteredRecords.length === 0 ? (
              <section className="kitchen-card p-6">
                <h2 className="text-lg font-bold">
                  {records.length === 0 ? "No campus drops" : "No drops in this queue"}
                </h2>
                <p className="mt-2 text-sm text-[var(--k-muted)]">
                  {records.length === 0
                    ? "This branch has no published drops in its authorised campus scope."
                    : "Switch filter tabs to view other active or completed drops."}
                </p>
              </section>
            ) : (
              <div className="space-y-5">
                {filteredRecords.map(record => {
                  const action: RestaurantDropAction | null = record.drop.status === "LOCKED"
                    ? "START_PREPARING"
                    : record.drop.status === "PREPARING" ? "MARK_READY" : null;
                  const operation = action ? `${record.drop.id}:${action}` : "";
                  const minPercent = Math.min(100, Math.round((record.drop.activeCount / Math.max(1, record.drop.minimum)) * 100));
                  const isReadyOrDone = ["READY", "HANDED_OVER", "COMPLETE"].includes(record.drop.status);
                  return (
                    <article key={record.drop.id} className="kitchen-card p-5 sm:p-6">
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div>
                          <p className="text-sm text-[var(--k-muted)]">
                            {record.drop.gate} · Cutoff {formatIST(record.drop.cutoffAt)} IST · Pickup {formatIST(record.drop.pickupStartAt)}–{formatIST(record.drop.pickupEndAt)} IST
                          </p>
                          <h2 className="mt-1 text-xl font-bold">{record.drop.restaurant}</h2>
                          <p className="mt-1 text-sm text-[var(--k-muted)] tabular-nums" title={record.drop.id}>
                            Drop {record.drop.id.slice(0, 8)} · Min {record.drop.minimum} · Cap {record.drop.capacity}
                            {record.drop.finalCount !== null ? ` · Final qty ${record.drop.finalCount}` : " · Awaiting cutoff/lock"}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <span className={`kitchen-pill ${statusClass(record.drop.status)}`}>
                            {statusLabel(record.drop.status)}
                          </span>
                          {action ? (
                            <button
                              type="button"
                              onClick={() => void transition(record.drop.id, action, record.drop.version)}
                              disabled={pending !== null}
                              className="kitchen-btn kitchen-btn-primary disabled:opacity-50"
                            >
                              {pending === operation ? "Saving…" : action === "START_PREPARING" ? "Start preparation" : "Mark meals ready"}
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="mt-4">
                        <div className="mb-1.5 flex items-center justify-between text-xs text-[var(--k-muted)] tabular-nums">
                          <span>Threshold progress: {record.drop.activeCount} / {record.drop.minimum} required</span>
                          <span>{record.drop.activeCount} / {record.drop.capacity} capacity filled</span>
                        </div>
                        <div className="kitchen-progress-track" role="progressbar" aria-label="Progress toward minimum orders" aria-valuenow={Math.min(record.drop.activeCount, record.drop.minimum)} aria-valuemin={0} aria-valuemax={record.drop.minimum}>
                          <div className={`kitchen-progress-fill ${isReadyOrDone ? "ready" : ""}`} style={{ width: `${minPercent}%` }} />
                        </div>
                      </div>

                      <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
                        <Metric label="Committed" value={`${record.drop.activeCount} / ${record.drop.capacity}`} />
                        <Metric label="Final qty" value={record.drop.finalCount === null ? "Pending" : String(record.drop.finalCount)} />
                        <Metric label="Confirmed" value={String(record.confirmedCount)} />
                        <Metric label="Preparing" value={String(record.preparingCount)} />
                        <Metric label="Ready" value={String(record.readyCount)} />
                        <Metric label="In transit" value={String(record.inTransitCount)} />
                        <Metric label="Collected" value={String(record.collectedCount)} />
                        <Metric label="Est. settlement" value={formatPaise(record.estimatedSettlementPaise)} />
                      </div>

                      <div className="mt-5 overflow-x-auto rounded-xl border border-[var(--k-line)]">
                        <table className="w-full min-w-[30rem] border-collapse text-left text-sm">
                          <thead className="bg-[var(--k-surface)] text-xs font-semibold uppercase tracking-wide text-[var(--k-muted)]">
                            <tr>
                              <th className="px-4 py-3">Menu item</th>
                              <th className="px-4 py-3">Portion</th>
                              <th className="px-4 py-3 text-right">Qty</th>
                              <th className="px-4 py-3 text-right">Settlement / meal</th>
                              <th className="px-4 py-3 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody>
                            {record.quantities.map(quantity => {
                              const item = record.drop.items.find(candidate => candidate.id === quantity.itemId);
                              return (
                                <tr key={quantity.itemId} className="border-t border-[var(--k-line)]">
                                  <td className="px-4 py-3 font-medium">{item?.name ?? "Drop item"}</td>
                                  <td className="px-4 py-3 text-[var(--k-muted)]">{item?.portion ?? "—"}</td>
                                  <td className="px-4 py-3 text-right font-bold tabular-nums">{quantity.count}</td>
                                  <td className="px-4 py-3 text-right tabular-nums">{formatPaise(quantity.settlementPaise)}</td>
                                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{formatPaise(quantity.count * quantity.settlementPaise)}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {record.trips.length ? (
                        <div className="mt-4 space-y-2">
                          <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--k-muted)]">Handover &amp; delivery trips</h3>
                          {record.trips.map(trip => (
                            <div key={trip.id} className="kitchen-surface flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 text-sm tabular-nums">
                              <span>
                                <strong>Trip {trip.tripNumber}</strong> · {trip.assignedCount}/{trip.capacity} meals · {trip.status}
                                {trip.departedAt ? ` · Dep ${formatIST(trip.departedAt)}` : ""}
                                {trip.arrivedAt ? ` · Arr ${formatIST(trip.arrivedAt)}` : ""}
                              </span>
                              <span className="text-[var(--k-muted)]">
                                Est. {trip.estimatedCostPaise === null ? "proposal-only / none" : formatPaise(trip.estimatedCostPaise)}
                                {" · "}
                                Actual {trip.actualCostPaise === null ? "unknown (not recorded)" : formatPaise(trip.actualCostPaise)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}

                      <p className="mt-4 text-xs text-[var(--k-muted)]">
                        Preparation, handover, pickup and settlement figures are simulated locally from the shared core database. No real food order, payment or dispatch occurs.
                      </p>
                    </article>
                  );
                })}
              </div>
            )}

            <OpsPanel records={records} menu={menu} />
          </>
        )}
      </main>
    </div>
  );
}

function OverviewTile({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="kitchen-card p-4">
      <p className="text-xs font-medium text-[var(--k-muted)]">{label}</p>
      <p className={`mt-1.5 text-xl font-bold tabular-nums ${accent ? "text-[var(--k-accent)]" : ""}`}>{value}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="kitchen-surface p-3">
      <p className="text-xs text-[var(--k-muted)]">{label}</p>
      <p className="mt-1 font-bold tabular-nums">{value}</p>
    </div>
  );
}

function statusClass(status: DropState): string {
  if (status === "OPEN") return "kitchen-pill-open";
  if (status === "CONFIRMED") return "kitchen-pill-confirmed";
  if (status === "LOCKED") return "kitchen-pill-locked";
  if (status === "PREPARING") return "kitchen-pill-preparing";
  if (status === "READY") return "kitchen-pill-ready";
  if (status === "HANDED_OVER") return "kitchen-pill-handed";
  if (status === "COMPLETE") return "kitchen-pill-complete";
  if (status === "CLOSED_WITH_UNCLAIMED" || status === "EXPIRED") return "kitchen-pill-expired";
  return "kitchen-pill-neutral";
}

function statusLabel(status: DropState): string {
  if (status === "OPEN") return "Pending confirmation";
  if (status === "CONFIRMED") return "Confirmed · accepting";
  if (status === "LOCKED") return "Locked · ready to prep";
  if (status === "PREPARING") return "Preparing";
  if (status === "READY") return "Ready for handover";
  if (status === "HANDED_OVER") return "Handed over";
  if (status === "COMPLETE") return "Complete";
  if (status === "CLOSED_WITH_UNCLAIMED") return "Closed · unclaimed";
  if (status === "EXPIRED") return "Expired";
  return "Cancelled";
}

async function fetchKitchen(): Promise<KitchenRecord[]> {
  const response = await fetch(CORE_ROUTE_PATHS.kitchen, { cache: "no-store", credentials: "same-origin" });
  const body = await response.json() as ApiSuccess<KitchenRecord[]> | ApiFailure;
  if (!response.ok || "error" in body) {
    if ("error" in body) {
      throw new KitchenFetchError(body.error.message, body.error.code);
    }
    throw new KitchenFetchError("Kitchen data could not be loaded.");
  }
  return body.data;
}

async function fetchMenu(): Promise<MenuMeal[]> {
  const response = await fetch(CORE_ROUTE_PATHS.menu, { cache: "no-store", credentials: "same-origin" });
  const body = await response.json() as ApiSuccess<MenuMeal[]> | ApiFailure;
  if (!response.ok || "error" in body) {
    return [];
  }
  return body.data;
}
