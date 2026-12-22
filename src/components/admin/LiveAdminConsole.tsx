"use client";

import React, { useMemo, useRef, useState } from "react";
import { formatPaise } from "@/lib/money";
import { formatIST } from "@/lib/time";
import { computeWorstAllowedMix, formatInr } from "@/server/ops/economics.mjs";
import type {
  OpsLiveDashboard,
  OpsProposal,
  OpsTicket,
  ProposalDecision,
} from "@/server/ops/types";
import styles from "./admin.module.css";

type AdminTab = "overview" | "approvals" | "drops" | "support" | "economics";

function statusPillClass(state: string): string {
  if (state === "LOCKED" || state === "APPROVED" || state === "RESOLVED" || state === "COMPLETE") {
    return `${styles.statusPill} ${styles.statusLocked}`;
  }
  if (state === "EXPIRED" || state === "DECLINED" || state === "CANCELLED") {
    return `${styles.statusPill} ${styles.statusRisk}`;
  }
  if (state === "OPEN" || state === "SUBMITTED" || state === "CHANGES_REQUESTED") {
    return `${styles.statusPill} ${styles.statusOpen}`;
  }
  return `${styles.statusPill} ${styles.statusNeutral}`;
}

function makeKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : String(Date.now());
  return `${prefix}-${rand}`;
}

export function LiveAdminConsole({
  initialDashboard,
}: {
  initialDashboard: OpsLiveDashboard;
}) {
  const [dashboard, setDashboard] = useState<OpsLiveDashboard>(initialDashboard);
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [refreshing, setRefreshing] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  // Approvals state
  const [proposalFilter, setProposalFilter] = useState<string>("ALL");
  const [selectedProposal, setSelectedProposal] = useState<OpsProposal | null>(null);
  const [reviewReason, setReviewReason] = useState("");
  const [submittingReview, setSubmittingReview] = useState(false);
  const lastProposalTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Support state
  const [ticketRoleFilter, setTicketRoleFilter] = useState<"ALL" | "STUDENT" | "RESTAURANT">("ALL");
  const [selectedTicketId, setSelectedTicketId] = useState<string>(
    initialDashboard.tickets[0]?.ticketId ?? "",
  );
  const [replyText, setReplyText] = useState("");
  const [resolutionText, setResolutionText] = useState("");
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Operational controls wired to M2 core endpoints
  const [opBusy, setOpBusy] = useState(false);
  const [actualCostRupees, setActualCostRupees] = useState("");
  const [pickupCredential, setPickupCredential] = useState("");

  const primaryDrop = dashboard.drops[0] ?? null;
  const primaryFacts = dashboard.summary.drops[0] ?? null;

  const filteredProposals = useMemo(() => {
    return dashboard.proposals.filter((p) =>
      proposalFilter === "ALL" ? true : p.status === proposalFilter,
    );
  }, [dashboard.proposals, proposalFilter]);

  const filteredTickets = useMemo(() => {
    return dashboard.tickets.filter((t) =>
      ticketRoleFilter === "ALL" ? true : t.creatorRole === ticketRoleFilter,
    );
  }, [dashboard.tickets, ticketRoleFilter]);

  const selectedTicket: OpsTicket | null = useMemo(
    () =>
      filteredTickets.find((t) => t.ticketId === selectedTicketId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, selectedTicketId],
  );

  const proposalWorstMix = useMemo(() => {
    if (!selectedProposal || selectedProposal.estimatedTripCostPaise === null) return null;
    return computeWorstAllowedMix(
      selectedProposal.items,
      selectedProposal.minimum,
      selectedProposal.estimatedTripCostPaise,
    );
  }, [selectedProposal]);

  const refreshDashboard = async () => {
    setRefreshing(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/v1/ops/dashboard?campusId=${encodeURIComponent(dashboard.campusId)}`,
        { credentials: "same-origin", cache: "no-store" },
      );
      const json = (await res.json()) as {
        data?: OpsLiveDashboard;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setApiError(json.error?.message ?? `Refresh failed (${res.status}).`);
        return;
      }
      setDashboard(json.data);
      setStatusNotice("Refreshed from shared SQLite database.");
    } catch {
      setApiError("Network error while refreshing /api/v1/ops/dashboard.");
    } finally {
      setRefreshing(false);
    }
  };

  const openProposalDrawer = (proposal: OpsProposal, trigger: HTMLButtonElement | null) => {
    lastProposalTriggerRef.current = trigger;
    setSelectedProposal(proposal);
    setReviewReason("");
    setApiError(null);
  };

  const closeProposalDrawer = () => {
    setSelectedProposal(null);
    window.requestAnimationFrame(() => lastProposalTriggerRef.current?.focus());
  };

  const submitProposalDecision = async (decision: ProposalDecision) => {
    if (!selectedProposal || submittingReview) return;
    if (decision !== "APPROVED" && !reviewReason.trim()) {
      setApiError("Enter a review reason before requesting changes or declining.");
      return;
    }
    setSubmittingReview(true);
    setApiError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(
        `/api/v1/ops/proposals/${encodeURIComponent(selectedProposal.proposalId)}/decision`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "Idempotency-Key": makeKey("proposal-decision"),
          },
          body: JSON.stringify({
            expectedVersion: selectedProposal.version,
            decision,
            reason: reviewReason.trim() || undefined,
          }),
        },
      );
      const json = (await res.json()) as {
        data?: OpsProposal;
        error?: { message?: string };
      };
      if (!res.ok || !json.data) {
        setApiError(json.error?.message ?? `Decision failed (${res.status}).`);
        return;
      }
      setStatusNotice(
        decision === "APPROVED" && json.data.publishedDropId
          ? `Approved & published drop ${json.data.publishedDropId}.`
          : `Proposal updated to ${json.data.status}.`,
      );
      closeProposalDrawer();
      await refreshDashboard();
    } catch {
      setApiError("Network error while submitting proposal decision.");
    } finally {
      setSubmittingReview(false);
    }
  };

  const sendTicketReply = async () => {
    if (!selectedTicket || !replyText.trim() || submittingTicket) return;
    setSubmittingTicket(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/v1/ops/tickets/${encodeURIComponent(selectedTicket.ticketId)}/messages`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "Idempotency-Key": makeKey("ticket-msg"),
          },
          body: JSON.stringify({
            message: replyText.trim(),
            expectedVersion: selectedTicket.version,
          }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Reply failed (${res.status}).`);
        return;
      }
      setReplyText("");
      setStatusNotice("Private reply saved to shared database.");
      await refreshDashboard();
    } catch {
      setApiError("Network error while posting reply.");
    } finally {
      setSubmittingTicket(false);
    }
  };

  const updateTicketStatus = async (status: "ACKNOWLEDGED" | "RESOLVED") => {
    if (!selectedTicket || submittingTicket) return;
    if (status === "RESOLVED" && !resolutionText.trim()) {
      setApiError("Enter a public resolution note before resolving the ticket.");
      return;
    }
    setSubmittingTicket(true);
    setApiError(null);
    try {
      const res = await fetch(
        `/api/v1/ops/tickets/${encodeURIComponent(selectedTicket.ticketId)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "Idempotency-Key": makeKey("ticket-status"),
          },
          body: JSON.stringify({
            status,
            expectedVersion: selectedTicket.version,
            ...(status === "RESOLVED" ? { resolution: resolutionText.trim() } : {}),
          }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Status update failed (${res.status}).`);
        return;
      }
      setResolutionText("");
      setStatusNotice(`Ticket marked ${status}.`);
      await refreshDashboard();
    } catch {
      setApiError("Network error while updating ticket.");
    } finally {
      setSubmittingTicket(false);
    }
  };

  const dispatchTrip = async (tripId: string, expectedDropVersion: number) => {
    if (opBusy) return;
    setOpBusy(true);
    setApiError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/v1/core/trips/${encodeURIComponent(tripId)}/dispatch`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": makeKey("trip-dispatch"),
        },
        body: JSON.stringify({ expectedDropVersion }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Dispatch failed (${res.status}).`);
        return;
      }
      setStatusNotice(`Trip ${tripId.slice(0, 8)} dispatched (drop HANDED_OVER).`);
      await refreshDashboard();
    } catch {
      setApiError("Network error while dispatching trip.");
    } finally {
      setOpBusy(false);
    }
  };

  const arriveTrip = async (tripId: string, expectedDropVersion: number) => {
    if (opBusy) return;
    const raw = actualCostRupees.trim();
    let actualCostPaise: number | null = null;
    if (raw !== "") {
      const parsed = Number(raw);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setApiError("Actual trip cost must be a non-negative amount in rupees, or leave blank for NULL.");
        return;
      }
      actualCostPaise = Math.round(parsed * 100);
    }
    setOpBusy(true);
    setApiError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(`/api/v1/core/trips/${encodeURIComponent(tripId)}/arrive`, {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": makeKey("trip-arrive"),
        },
        body: JSON.stringify({ expectedDropVersion, actualCostPaise }),
      });
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Arrival failed (${res.status}).`);
        return;
      }
      setActualCostRupees("");
      setStatusNotice(
        actualCostPaise === null
          ? `Trip ${tripId.slice(0, 8)} arrived with unknown actual cost (NULL).`
          : `Trip ${tripId.slice(0, 8)} arrived (actual cost ${formatPaise(actualCostPaise)}).`,
      );
      await refreshDashboard();
    } catch {
      setApiError("Network error while marking trip arrival.");
    } finally {
      setOpBusy(false);
    }
  };

  const redeemPickup = async () => {
    const token = pickupCredential.trim();
    if (!token || opBusy) return;
    setOpBusy(true);
    setApiError(null);
    setStatusNotice(null);
    try {
      const res = await fetch("/api/v1/core/pickups/redeem", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "Idempotency-Key": makeKey("pickup-redeem"),
        },
        body: JSON.stringify({ credential: token }),
      });
      const json = (await res.json()) as {
        data?: { order?: { id: string } };
        error?: { message?: string };
      };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Redemption failed (${res.status}).`);
        return;
      }
      setPickupCredential("");
      setStatusNotice(
        `Pickup redeemed${json.data?.order?.id ? ` for order ${json.data.order.id.slice(0, 8)}` : ""}.`,
      );
      await refreshDashboard();
    } catch {
      setApiError("Network error while redeeming pickup credential.");
    } finally {
      setOpBusy(false);
    }
  };

  const closeUnclaimed = async (dropId: string, expectedVersion: number) => {
    if (opBusy) return;
    setOpBusy(true);
    setApiError(null);
    setStatusNotice(null);
    try {
      const res = await fetch(
        `/api/v1/core/drops/${encodeURIComponent(dropId)}/close-unclaimed`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: {
            "content-type": "application/json",
            "Idempotency-Key": makeKey("close-unclaimed"),
          },
          body: JSON.stringify({ expectedVersion }),
        },
      );
      const json = (await res.json()) as { error?: { message?: string } };
      if (!res.ok) {
        setApiError(json.error?.message ?? `Close unclaimed failed (${res.status}).`);
        return;
      }
      setStatusNotice(`Closed unclaimed meals for drop ${dropId.slice(0, 8)}.`);
      await refreshDashboard();
    } catch {
      setApiError("Network error while closing unclaimed meals.");
    } finally {
      setOpBusy(false);
    }
  };

  const progressPct = primaryDrop
    ? Math.min(100, Math.round((primaryDrop.activeCount / Math.max(1, primaryDrop.capacity)) * 100))
    : 0;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <div className={styles.brandGroup}>
            <span className={styles.brandDot} aria-hidden="true" />
            <div>
              <div className={styles.brandTitle}>Campus Drops / Operations</div>
              <div className={styles.brandSub}>
                {dashboard.campusName} · Shared SQLite DB
              </div>
            </div>
          </div>

          <div className={styles.headerMeta}>
            <span>Clock: {formatIST(dashboard.serviceClock)} IST</span>
            <span>Refreshed: {formatIST(dashboard.serverTime)} IST</span>
            <span className={styles.simBadge}>SIMULATED · CORE DB</span>
            <button
              type="button"
              className={styles.btn}
              onClick={refreshDashboard}
              disabled={refreshing}
            >
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          </div>
        </div>
      </header>

      <div className={styles.navWrap}>
        <div className={styles.container}>
          <nav className={styles.tabs} aria-label="Admin sections">
            {(
              [
                ["overview", "Overview", null],
                ["approvals", "Approvals", dashboard.proposals.length],
                ["drops", "Live drops", dashboard.drops.length],
                ["support", "Support", dashboard.tickets.length],
                ["economics", "Economics", null],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                className={`${styles.tabBtn} ${activeTab === id ? styles.tabBtnActive : ""}`}
                aria-current={activeTab === id ? "page" : undefined}
                onClick={() => setActiveTab(id)}
              >
                {label}
                {count !== null && <span className={styles.tabCount}>{count}</span>}
              </button>
            ))}
          </nav>
        </div>
      </div>

      <main className={styles.main}>
        <div className={styles.container}>
          {apiError && (
            <div className={styles.calloutStale} role="alert">
              <span>
                <strong>Error:</strong> {apiError}
              </span>
              <button type="button" className={styles.btn} onClick={() => setApiError(null)}>
                Dismiss
              </button>
            </div>
          )}

          {statusNotice && (
            <div className={styles.calloutNeutral} role="status">
              {statusNotice}
            </div>
          )}

          {activeTab === "overview" && (
            <>
              <section className={styles.kpiGrid} aria-label="Live metrics">
                <article className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Active commitments</span>
                  <strong className={styles.kpiValue}>
                    {primaryDrop
                      ? `${primaryDrop.activeCount} / ${primaryDrop.minimum}`
                      : String(dashboard.summary.totalActiveCommitments)}
                  </strong>
                  <span className={styles.kpiSub}>
                    {primaryDrop?.finalCount !== null && primaryDrop?.finalCount !== undefined
                      ? `Final: ${primaryDrop.finalCount} · Collected: ${dashboard.summary.totalCollectedCount}`
                      : "Waiting for minimum"}
                  </span>
                </article>
                <article className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Authorised holds</span>
                  <strong className={styles.kpiValue}>
                    {formatPaise(dashboard.summary.totalHeldPaise)}
                  </strong>
                  <span className={styles.kpiSub}>
                    Released: {formatPaise(dashboard.summary.totalReleasedPaise)}
                  </span>
                </article>
                <article className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Captured gross</span>
                  <strong className={styles.kpiValue}>
                    {formatPaise(dashboard.summary.totalGrossPaise)}
                  </strong>
                  <span className={styles.kpiSub}>
                    {dashboard.summary.totalCapturedCount} captured orders
                  </span>
                </article>
                <article className={styles.kpiCard}>
                  <span className={styles.kpiLabel}>Est. contribution</span>
                  <strong
                    className={`${styles.kpiValue} ${
                      (dashboard.summary.estimatedContributionPaise ?? 0) < 0
                        ? styles.kpiValueNegative
                        : ""
                    }`}
                  >
                    {dashboard.summary.estimatedContributionPaise === null
                      ? "Provisional"
                      : formatInr(dashboard.summary.estimatedContributionPaise)}
                  </strong>
                  <span className={styles.kpiSub}>
                    {dashboard.summary.dataCompleteness === "COMPLETE"
                      ? "Simulated totals"
                      : "Provisional (missing actual trip cost)"}
                  </span>
                </article>
              </section>

              <div className={styles.twoCol}>
                <section className={styles.card}>
                  <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>
                      {primaryDrop
                        ? `${primaryDrop.restaurant} · ${primaryDrop.gate}`
                        : "No active drops"}
                    </h2>
                    {primaryDrop && (
                      <span className={statusPillClass(primaryDrop.status)}>
                        {primaryDrop.status}
                      </span>
                    )}
                  </div>
                  {primaryDrop ? (
                    <>
                      <p className={styles.muted}>
                        Drop {primaryDrop.id} · Cutoff {formatIST(primaryDrop.cutoffAt)} IST ·
                        Pickup {formatIST(primaryDrop.pickupStartAt)}–
                        {formatIST(primaryDrop.pickupEndAt)} IST
                      </p>
                      <div
                        className={styles.progressTrack}
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={primaryDrop.capacity}
                        aria-valuenow={primaryDrop.activeCount}
                      >
                        <div className={styles.progressFill} style={{ width: `${progressPct}%` }} />
                      </div>
                      <p className={styles.muted}>
                        {primaryFacts
                          ? `Held ${formatPaise(primaryFacts.heldPaise)} · Captured ${formatPaise(primaryFacts.grossPaise)} · Collected ${primaryFacts.collectedCount}`
                          : "Financial facts loaded from core."}
                      </p>
                    </>
                  ) : (
                    <p className={styles.muted}>No drops are currently published for this campus.</p>
                  )}
                </section>

                <section className={styles.card}>
                  <div className={styles.cardHeader}>
                    <h2 className={styles.cardTitle}>Exceptions &amp; queue</h2>
                  </div>
                  <ul className={styles.list}>
                    <li className={styles.listItem}>
                      <div className={styles.listItemBody}>
                        <p className={styles.listItemTitle}>
                          {dashboard.proposals.filter((p) => p.status === "SUBMITTED").length} pending proposals
                        </p>
                        <p className={styles.muted}>Review terms, worst-mix viability, and publish once.</p>
                      </div>
                      <button type="button" className={styles.btn} onClick={() => setActiveTab("approvals")}>
                        Open
                      </button>
                    </li>
                    <li className={styles.listItem}>
                      <div className={styles.listItemBody}>
                        <p className={styles.listItemTitle}>
                          {dashboard.tickets.filter((t) => t.status !== "RESOLVED").length} open support tickets
                        </p>
                        <p className={styles.muted}>
                          Student: {dashboard.tickets.filter((t) => t.creatorRole === "STUDENT").length} ·
                          Restaurant: {dashboard.tickets.filter((t) => t.creatorRole === "RESTAURANT").length}
                        </p>
                      </div>
                      <button type="button" className={styles.btn} onClick={() => setActiveTab("support")}>
                        Open
                      </button>
                    </li>
                  </ul>
                </section>
              </div>
            </>
          )}

          {activeTab === "approvals" && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Restaurant proposals</h2>
                <select
                  className={styles.select}
                  value={proposalFilter}
                  onChange={(e) => setProposalFilter(e.target.value)}
                >
                  <option value="ALL">All</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="CHANGES_REQUESTED">Changes requested</option>
                  <option value="APPROVED">Approved</option>
                  <option value="DECLINED">Declined</option>
                </select>
              </div>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <thead className={styles.tableHeaderDesktop}>
                    <tr>
                      <th>Proposal</th>
                      <th>Kitchen</th>
                      <th>Min / Cap</th>
                      <th>Cutoff</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProposals.length === 0 ? (
                      <tr>
                        <td colSpan={6}>No proposals found in the shared database yet.</td>
                      </tr>
                    ) : (
                      filteredProposals.map((p) => (
                        <tr key={p.proposalId}>
                          <td data-label="Proposal">
                            <button
                              type="button"
                              className={styles.rowBtn}
                              onClick={(e) => openProposalDrawer(p, e.currentTarget)}
                            >
                              {p.proposalId.slice(0, 8)} (rev {p.revision}, v{p.version})
                            </button>
                          </td>
                          <td data-label="Kitchen">{p.restaurant}</td>
                          <td data-label="Min / Cap">
                            {p.minimum} / {p.capacity}
                          </td>
                          <td data-label="Cutoff">{formatIST(p.cutoffAt)} IST</td>
                          <td data-label="Status">
                            <span className={statusPillClass(p.status)}>{p.status}</span>
                          </td>
                          <td data-label="Action">
                            <button
                              type="button"
                              className={styles.btn}
                              onClick={(e) => openProposalDrawer(p, e.currentTarget)}
                            >
                              Review
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === "drops" && (
            <div className={styles.twoCol}>
              <section className={styles.card}>
                <h2 className={styles.cardTitle}>Live drop operations</h2>
                {dashboard.drops.map((d) => (
                  <div key={d.id} className={styles.calloutNeutral}>
                    <div className={styles.cardHeader}>
                      <strong>{d.restaurant} · {d.gate}</strong>
                      <span className={statusPillClass(d.status)}>{d.status}</span>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Original pickup</span>
                      <strong>
                        {formatIST(d.pickupStartAt)}–{formatIST(d.pickupEndAt)} IST
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Revised ETA</span>
                      <strong>{d.revisedEta ? `${formatIST(d.revisedEta)} IST` : "None published"}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Commitments / Final</span>
                      <strong>
                        {d.activeCount} / {d.capacity} {d.finalCount !== null ? `(final ${d.finalCount})` : ""}
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Trips</span>
                      <strong>{d.trips.length}</strong>
                    </div>
                    {d.trips.map((trip) => (
                      <div key={trip.id} style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid #e6e6e2" }}>
                        <div className={styles.kvRow}>
                          <span>
                            Trip #{trip.tripNumber} ({trip.id.slice(0, 8)}) · {trip.status}
                          </span>
                          <strong>
                            {trip.assignedCount} / {trip.capacity}
                          </strong>
                        </div>
                        <div className={styles.kvRow}>
                          <span>Est. / Actual cost</span>
                          <strong>
                            {trip.estimatedCostPaise === null ? "NULL" : formatPaise(trip.estimatedCostPaise)} /{" "}
                            {trip.actualCostPaise === null ? "NULL" : formatPaise(trip.actualCostPaise)}
                          </strong>
                        </div>
                        <div className={styles.controlGroup} style={{ marginTop: 8 }}>
                          {trip.status === "PLANNED" && d.status === "READY" && (
                            <button
                              type="button"
                              className={`${styles.btn} ${styles.btnPrimary}`}
                              disabled={opBusy}
                              onClick={() => dispatchTrip(trip.id, d.version)}
                            >
                              Dispatch trip
                            </button>
                          )}
                          {trip.status === "DEPARTED" && (
                            <>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                className={styles.input}
                                placeholder="Actual cost ₹ (blank = NULL)"
                                value={actualCostRupees}
                                onChange={(e) => setActualCostRupees(e.target.value)}
                              />
                              <button
                                type="button"
                                className={`${styles.btn} ${styles.btnPrimary}`}
                                disabled={opBusy}
                                onClick={() => arriveTrip(trip.id, d.version)}
                              >
                                Mark arrived
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                    {d.status === "HANDED_OVER" && d.trips.every((t) => t.status === "ARRIVED" || t.status === "CLOSED") && (
                      <div style={{ marginTop: 10 }}>
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={opBusy}
                          onClick={() => closeUnclaimed(d.id, d.version)}
                        >
                          Close unclaimed meals
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                <div className={styles.calloutNeutral}>
                  <label htmlFor="live-pickup-credential" style={{ display: "block", fontWeight: 600, marginBottom: 6 }}>
                    Verify pickup credential (single-use HMAC token; never logged or put in URL)
                  </label>
                  <div className={styles.controlGroup}>
                    <input
                      id="live-pickup-credential"
                      type="text"
                      className={styles.input}
                      style={{ flex: 1 }}
                      placeholder="Paste student pickup credential..."
                      value={pickupCredential}
                      onChange={(e) => setPickupCredential(e.target.value)}
                      autoComplete="off"
                    />
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnPrimary}`}
                      disabled={opBusy || !pickupCredential.trim()}
                      onClick={redeemPickup}
                    >
                      Redeem pickup
                    </button>
                  </div>
                </div>

                {dashboard.unavailableActions.length > 0 && (
                  <div className={styles.callout}>
                    <strong>Unsupported in M2 core:</strong>
                    <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
                      {dashboard.unavailableActions.map((msg) => (
                        <li key={msg}>{msg}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className={styles.card}>
                <h2 className={styles.cardTitle}>Merged activity timeline</h2>
                <ul className={styles.list}>
                  {dashboard.activity.length === 0 ? (
                    <li className={styles.listItem}>
                      <p className={styles.muted}>No activity events recorded yet.</p>
                    </li>
                  ) : (
                    dashboard.activity.slice(0, 20).map((e) => (
                      <li key={e.id} className={styles.listItem}>
                        <div className={styles.listItemBody}>
                          <p className={styles.listItemTitle}>
                            {e.action} · {e.entityId.slice(0, 8)}
                          </p>
                          <p className={styles.muted}>
                            {e.summary} ({formatIST(e.createdAt)} IST)
                          </p>
                        </div>
                      </li>
                    ))
                  )}
                </ul>
              </section>
            </div>
          )}

          {activeTab === "support" && (
            <div className={styles.twoCol}>
              <section className={styles.card}>
                <div className={styles.cardHeader}>
                  <h2 className={styles.cardTitle}>Support inbox</h2>
                  <div className={styles.controlGroup}>
                    {(["ALL", "STUDENT", "RESTAURANT"] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        className={`${styles.btn} ${ticketRoleFilter === r ? styles.btnPrimary : ""}`}
                        onClick={() => setTicketRoleFilter(r)}
                      >
                        {r === "ALL" ? "All" : r === "STUDENT" ? "Student" : "Restaurant"}
                      </button>
                    ))}
                  </div>
                </div>
                <ul className={styles.list}>
                  {filteredTickets.length === 0 ? (
                    <li className={styles.listItem}>
                      <p className={styles.muted}>No tickets in this queue yet.</p>
                    </li>
                  ) : (
                    filteredTickets.map((t) => (
                      <li key={t.ticketId} className={styles.listItem}>
                        <div className={styles.listItemBody}>
                          <button
                            type="button"
                            className={styles.rowBtn}
                            onClick={() => setSelectedTicketId(t.ticketId)}
                          >
                            {t.subject} ({t.creatorRole})
                          </button>
                          <p className={styles.muted}>
                            {t.orderId ? `Order ${t.orderId.slice(0, 8)}` : `Drop ${t.dropId?.slice(0, 8)}`} ·{" "}
                            {t.type} · {formatIST(t.createdAt)} IST
                          </p>
                        </div>
                        <span className={statusPillClass(t.status)}>{t.status}</span>
                      </li>
                    ))
                  )}
                </ul>
              </section>

              <section className={styles.card}>
                {selectedTicket ? (
                  <>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>{selectedTicket.subject}</h2>
                      <span className={statusPillClass(selectedTicket.status)}>
                        {selectedTicket.status}
                      </span>
                    </div>
                    <p className={styles.muted} style={{ marginBottom: 12 }}>
                      Private {selectedTicket.creatorRole} thread · v{selectedTicket.version}
                    </p>
                    {selectedTicket.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`${styles.messageBubble} ${
                          m.authorRole === "ADMIN" ? styles.messageBubbleAdmin : ""
                        }`}
                      >
                        <div className={styles.muted}>
                          <strong>{m.authorRole}</strong> · {formatIST(m.createdAt)} IST
                        </div>
                        <div>{m.body}</div>
                      </div>
                    ))}
                    <textarea
                      className={styles.textarea}
                      placeholder="Write a private reply..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                    />
                    <div className={styles.controlGroup} style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnPrimary}`}
                        disabled={submittingTicket || !replyText.trim()}
                        onClick={sendTicketReply}
                      >
                        Send reply
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled={submittingTicket || selectedTicket.status !== "OPEN"}
                        onClick={() => updateTicketStatus("ACKNOWLEDGED")}
                      >
                        Acknowledge
                      </button>
                    </div>
                    {selectedTicket.status !== "RESOLVED" && (
                      <div style={{ marginTop: 14 }}>
                        <input
                          className={styles.input}
                          style={{ width: "100%", marginBottom: 8 }}
                          placeholder="Public resolution message required to resolve..."
                          value={resolutionText}
                          onChange={(e) => setResolutionText(e.target.value)}
                        />
                        <button
                          type="button"
                          className={styles.btn}
                          disabled={submittingTicket || !resolutionText.trim()}
                          onClick={() => updateTicketStatus("RESOLVED")}
                        >
                          Resolve ticket
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <p className={styles.muted}>Select a ticket to view conversation history.</p>
                )}
              </section>
            </div>
          )}

          {activeTab === "economics" && (
            <section className={styles.card}>
              <div className={styles.cardHeader}>
                <h2 className={styles.cardTitle}>Financial reconciliation</h2>
                <span className={styles.simBadge}>
                  {dashboard.summary.dataCompleteness}
                </span>
              </div>
              <div className={styles.kvRow}>
                <span>Authorised holds (excluded from gross)</span>
                <strong>{formatPaise(dashboard.summary.totalHeldPaise)}</strong>
              </div>
              <div className={styles.kvRow}>
                <span>Released holds</span>
                <strong>{formatPaise(dashboard.summary.totalReleasedPaise)}</strong>
              </div>
              <div className={styles.kvRow}>
                <span>Captured gross</span>
                <strong>{formatPaise(dashboard.summary.totalGrossPaise)}</strong>
              </div>
              <div className={styles.kvRow}>
                <span>Refunds</span>
                <strong>{formatPaise(dashboard.summary.totalRefundPaise)}</strong>
              </div>
              <div className={styles.kvRow}>
                <span>Restaurant settlement</span>
                <strong>
                  {dashboard.summary.totalSettlementPaise === null
                    ? "Unavailable (0 captured)"
                    : formatPaise(dashboard.summary.totalSettlementPaise)}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Tax (illustrative)</span>
                <strong>
                  {dashboard.summary.totalTaxPaise === null
                    ? "Unavailable (0 captured)"
                    : formatPaise(dashboard.summary.totalTaxPaise)}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Support &amp; payment</span>
                <strong>
                  {dashboard.summary.totalSupportPaise === null
                    ? "Unavailable (0 captured)"
                    : formatPaise(dashboard.summary.totalSupportPaise)}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Trip cost (estimated / actual)</span>
                <strong>
                  {dashboard.summary.totalTripEstimatedPaise === null
                    ? "Unknown (NULL)"
                    : formatPaise(dashboard.summary.totalTripEstimatedPaise)}{" "}
                  /{" "}
                  {dashboard.summary.totalTripActualPaise === null
                    ? "Pending actual"
                    : formatPaise(dashboard.summary.totalTripActualPaise)}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Estimated contribution</span>
                <strong>
                  {dashboard.summary.estimatedContributionPaise === null
                    ? "Provisional (missing trip cost)"
                    : formatInr(dashboard.summary.estimatedContributionPaise)}
                </strong>
              </div>
            </section>
          )}
        </div>
      </main>

      {selectedProposal && (
        <div
          className={styles.drawerBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="live-proposal-title"
        >
          <div className={styles.drawer}>
            <div className={styles.cardHeader}>
              <h2 id="live-proposal-title" className={styles.cardTitle}>
                Proposal {selectedProposal.proposalId.slice(0, 8)}
              </h2>
              <button type="button" className={styles.btn} onClick={closeProposalDrawer}>
                Close
              </button>
            </div>
            <p className={styles.muted}>
              {selectedProposal.restaurant} · {selectedProposal.pointLabel} · rev{" "}
              {selectedProposal.revision} · v{selectedProposal.version}
            </p>
            {selectedProposal.items.map((item) => (
              <div key={item.mealId} className={styles.calloutNeutral}>
                <strong>{item.name}</strong> ({item.portion}) — {formatPaise(item.customerPaise)}{" "}
                (settlement {formatPaise(item.settlementPaise)})
              </div>
            ))}
            {selectedProposal.estimatedTripCostPaise === null ? (
              <div className={styles.callout}>
                <strong>Trip cost unknown (provisional):</strong> Estimated trip cost was not
                provided; contribution and worst-mix viability are provisional until trip cost
                is supplied.
              </div>
            ) : (
              proposalWorstMix && !proposalWorstMix.insufficientData && (
                <div className={styles.callout}>
                  <strong>Worst-allowed-mix at {selectedProposal.minimum} meals:</strong>{" "}
                  {proposalWorstMix.lowestItemName} → {formatInr(proposalWorstMix.contributionPaise)}
                </div>
              )
            )}
            {selectedProposal.decisions.length > 0 && (
              <div className={styles.calloutNeutral}>
                <strong>Decision history:</strong>
                {selectedProposal.decisions.map((d) => (
                  <div key={d.id}>
                    Rev {d.revision}: {d.decision} — {d.reason}
                  </div>
                ))}
              </div>
            )}
            {selectedProposal.status === "SUBMITTED" && (
              <>
                <textarea
                  className={styles.textarea}
                  placeholder="Review reason (required for changes requested or decline)..."
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                />
                <div className={styles.controlGroup} style={{ marginTop: 12 }}>
                  <button
                    type="button"
                    className={`${styles.btn} ${styles.btnPrimary}`}
                    disabled={submittingReview}
                    onClick={() => submitProposalDecision("APPROVED")}
                  >
                    Approve &amp; publish
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={submittingReview}
                    onClick={() => submitProposalDecision("CHANGES_REQUESTED")}
                  >
                    Request changes
                  </button>
                  <button
                    type="button"
                    className={styles.btn}
                    disabled={submittingReview}
                    onClick={() => submitProposalDecision("DECLINED")}
                  >
                    Decline
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
