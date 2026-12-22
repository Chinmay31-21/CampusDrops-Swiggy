"use client";

import React, { useMemo, useRef, useState } from "react";
import styles from "./admin.module.css";
import {
  computeBatchEconomics,
  computeConversionRate,
  computeWorstAllowedMix,
  deduplicateEvents,
  formatInr,
  formatIstTime,
} from "../../server/ops/economics.mjs";
import type {
  OpsDashboardSnapshot,
  OpsProposal,
  OpsScenarioId,
  OpsTicket,
  OpsViewState,
  ProposalDecision,
} from "../../server/ops/types";

type AdminTab = "overview" | "approvals" | "drops" | "support" | "economics";

export interface AdminConsoleProps {
  snapshot: OpsDashboardSnapshot;
  initialViewState?: OpsViewState;
}

function statusPillClass(state: string): string {
  if (state === "LOCKED" || state === "APPROVED" || state === "RESOLVED") {
    return `${styles.statusPill} ${styles.statusLocked}`;
  }
  if (state === "EXPIRED" || state === "DECLINED" || state === "COST_RISK") {
    return `${styles.statusPill} ${styles.statusRisk}`;
  }
  if (state === "OPEN" || state === "SUBMITTED" || state === "CHANGES_REQUESTED") {
    return `${styles.statusPill} ${styles.statusOpen}`;
  }
  return `${styles.statusPill} ${styles.statusNeutral}`;
}

export function AdminConsole({
  snapshot,
  initialViewState = "ready",
}: AdminConsoleProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>("overview");
  const [viewState, setViewState] = useState<OpsViewState>(initialViewState);
  const [scenarioId, setScenarioId] = useState<OpsScenarioId>("waiting");

  // Approvals state (local simulation only; never persists or publishes)
  const [proposalFilter, setProposalFilter] = useState<string>("ALL");
  const [selectedProposal, setSelectedProposal] = useState<OpsProposal | null>(null);
  const [reviewReason, setReviewReason] = useState<string>("");
  const [reviewFeedback, setReviewFeedback] = useState<string | null>(null);
  const [simulatedDecision, setSimulatedDecision] = useState<Record<string, ProposalDecision>>({});
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);
  const lastProposalTriggerRef = useRef<HTMLButtonElement | null>(null);

  // Support state (read-only / clearly labelled local simulation note)
  const [ticketRoleFilter, setTicketRoleFilter] = useState<"ALL" | "STUDENT" | "RESTAURANT">("ALL");
  const [selectedTicketId, setSelectedTicketId] = useState<string>(
    snapshot.tickets[0]?.ticketId ?? "",
  );
  const [draftReply, setDraftReply] = useState<string>("");
  const [replyNotice, setReplyNotice] = useState<string | null>(null);

  // Redemption manual input (never logged or placed in URL)
  const [manualToken, setManualToken] = useState<string>("");

  const scenario = useMemo(
    () => snapshot.scenarios.find((s) => s.id === scenarioId) ?? snapshot.scenarios[0],
    [snapshot.scenarios, scenarioId],
  );

  const economics = useMemo(
    () =>
      computeBatchEconomics(snapshot.items, scenario.capturedQty, scenario.tripsPaise, {
        refundsPaise: scenario.refundsPaise,
        heldPaise: scenario.heldPaise,
        unknownTripCost: scenario.unknownTripCost,
      }),
    [snapshot.items, scenario],
  );

  const filteredProposals = useMemo(() => {
    const list = snapshot.proposals.filter((p) =>
      proposalFilter === "ALL" ? true : p.status === proposalFilter,
    );
    return [...list].sort(
      (a, b) => new Date(a.cutoffAt).getTime() - new Date(b.cutoffAt).getTime(),
    );
  }, [snapshot.proposals, proposalFilter]);

  const filteredTickets = useMemo(() => {
    return snapshot.tickets
      .filter((t) =>
        ticketRoleFilter === "ALL" ? true : t.creatorRole === ticketRoleFilter,
      )
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [snapshot.tickets, ticketRoleFilter]);

  const selectedTicket: OpsTicket | null = useMemo(
    () =>
      filteredTickets.find((t) => t.ticketId === selectedTicketId) ??
      filteredTickets[0] ??
      null,
    [filteredTickets, selectedTicketId],
  );

  const dedupedActivity = useMemo(
    () => deduplicateEvents(snapshot.activity),
    [snapshot.activity],
  );

  const proposalWorstMix = useMemo(() => {
    if (!selectedProposal || selectedProposal.estimatedTripCostPaise === null) return null;
    return computeWorstAllowedMix(
      selectedProposal.items,
      selectedProposal.minimum,
      selectedProposal.estimatedTripCostPaise,
    );
  }, [selectedProposal]);

  const zeroDenominatorFunnel = useMemo(() => computeConversionRate(0, 0), []);

  const progressPercent = Math.min(
    100,
    Math.round((scenario.active / Math.max(1, snapshot.drop.capacity)) * 100),
  );

  const openProposalDrawer = (
    proposal: OpsProposal,
    trigger: HTMLButtonElement | null,
  ) => {
    lastProposalTriggerRef.current = trigger;
    setSelectedProposal(proposal);
    setReviewFeedback(null);
  };

  const closeProposalDrawer = () => {
    setSelectedProposal(null);
    setReviewFeedback(null);
    window.requestAnimationFrame(() => {
      lastProposalTriggerRef.current?.focus();
    });
  };

  const handleSimulatedDecision = (decision: ProposalDecision) => {
    if (!selectedProposal || submittingReview) return;
    const trimmed = reviewReason.trim();
    if (decision !== "APPROVED" && !trimmed) {
      setReviewFeedback("Enter a review reason before requesting changes or declining.");
      return;
    }
    setSubmittingReview(true);
    setSimulatedDecision((prev) => ({
      ...prev,
      [selectedProposal.proposalId]: decision,
    }));
    setReviewFeedback(
      decision === "APPROVED"
        ? "Simulated locally only. Live publishing is disabled until M2 exposes publishApprovedDrop(tx, ...)."
        : `Recorded locally as ${decision} (simulation only — nothing persisted to DB).`,
    );
    setSubmittingReview(false);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <div className={styles.brandGroup}>
            <span className={styles.brandDot} aria-hidden="true" />
            <div>
              <div className={styles.brandTitle}>Campus Drops / Operations</div>
              <div className={styles.brandSub}>
                {snapshot.campusName} · {snapshot.serviceDayLabel}
              </div>
            </div>
          </div>

          <div className={styles.headerMeta}>
            <span>Clock: {formatIstTime(snapshot.serviceClock)}</span>
            <span>Refreshed: {formatIstTime(snapshot.lastRefreshedAt)}</span>
            <span className={styles.simBadge}>
              {snapshot.source === "SIMULATED" ? "SIMULATION · FIXTURE" : "LIVE"}
            </span>
          </div>
        </div>
      </header>

      {snapshot.fixtureMode && (
        <div className={styles.simBanner} role="region" aria-label="Simulation controls">
          <div className={`${styles.container} ${styles.simBannerInner}`}>
            <div>
              <strong>Fixture-only preview.</strong> Synthetic data from{" "}
              <code>TriMomo-M3/examples/scenarios.json</code>. Not connected to live auth,
              database, payments, or M2 core APIs.
            </div>
            <div className={styles.devControls}>
              <label htmlFor="ops-scenario-select">Scenario</label>
              <select
                id="ops-scenario-select"
                className={styles.select}
                value={scenarioId}
                onChange={(e) => setScenarioId(e.target.value as OpsScenarioId)}
              >
                {snapshot.scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>

              <label htmlFor="ops-view-state">UI state</label>
              <select
                id="ops-view-state"
                className={styles.select}
                value={viewState}
                onChange={(e) => setViewState(e.target.value as OpsViewState)}
              >
                <option value="ready">Ready</option>
                <option value="loading">Loading</option>
                <option value="empty">No data</option>
                <option value="stale">Stale</option>
                <option value="unavailable">Unavailable (503)</option>
                <option value="denied">Permission denied (403)</option>
              </select>
            </div>
          </div>
        </div>
      )}

      <div className={styles.navWrap}>
        <div className={styles.container}>
          <nav className={styles.tabs} aria-label="Admin sections">
            {(
              [
                ["overview", "Overview", null],
                ["approvals", "Approvals", snapshot.proposals.length],
                ["drops", "Live drops", 1],
                ["support", "Support", snapshot.tickets.length],
                ["economics", "Economics", null],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                className={`${styles.tabBtn} ${
                  activeTab === id ? styles.tabBtnActive : ""
                }`}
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
          {viewState === "loading" && (
            <div className={styles.stateCard} role="status" aria-live="polite">
              <h1 className={styles.cardTitle}>Loading operations snapshot…</h1>
              <p className={styles.muted}>
                Checking scoped campus commitments, pending proposals, and open tickets.
              </p>
            </div>
          )}

          {viewState === "empty" && (
            <div className={styles.stateCard} role="status">
              <h1 className={styles.cardTitle}>No drops scheduled for this service day</h1>
              <p className={styles.muted}>
                Zero active commitments. We do not show fabricated revenue or zeroed-out
                margin percentages when no drops exist.
              </p>
            </div>
          )}

          {viewState === "unavailable" && (
            <div className={styles.stateCard} role="alert">
              <h1 className={styles.cardTitle}>Ops service unavailable (503)</h1>
              <p className={styles.muted}>
                Read-only fallback active. M2 session helper and core database are not
                connected yet. No silent switch to fixture data occurs on live errors.
              </p>
              <button
                type="button"
                className={styles.btn}
                onClick={() => setViewState("ready")}
              >
                Return to simulation preview
              </button>
            </div>
          )}

          {viewState === "denied" && (
            <div className={styles.stateCard} role="alert">
              <h1 className={styles.cardTitle}>Permission denied (403)</h1>
              <p className={styles.muted}>
                Admin endpoints enforce campus and role checks on the server. Student and
                restaurant sessions cannot view /admin operations data.
              </p>
            </div>
          )}

          {(viewState === "ready" || viewState === "stale") && (
            <>
              {viewState === "stale" && (
                <div className={styles.calloutStale} role="status">
                  <span>
                    <strong>Stale data:</strong> Last successful refresh was{" "}
                    {formatIstTime(snapshot.lastRefreshedAt)}. Keeping prior snapshot
                    visible until connection recovers.
                  </span>
                  <button
                    type="button"
                    className={styles.btn}
                    onClick={() => setViewState("ready")}
                  >
                    Mark refreshed (sim)
                  </button>
                </div>
              )}

              <div className={styles.pageHeader}>
                <div>
                  <h1 className={styles.pageTitle}>
                    {activeTab === "overview" && "Dinner service overview"}
                    {activeTab === "approvals" && "Restaurant proposals"}
                    {activeTab === "drops" && "Live drops & pickup"}
                    {activeTab === "support" && "Support inbox"}
                    {activeTab === "economics" && "Batch economics & reconciliation"}
                  </h1>
                  <p className={styles.muted}>
                    {snapshot.drop.restaurant} · {snapshot.drop.gate} · Cutoff{" "}
                    {formatIstTime(snapshot.drop.cutoffAt)} · Pickup{" "}
                    {formatIstTime(snapshot.drop.pickupStartAt)}–
                    {formatIstTime(snapshot.drop.pickupEndAt)}
                  </p>
                </div>
              </div>

              {activeTab === "overview" && (
                <>
                  <section className={styles.kpiGrid} aria-label="Key metrics">
                    <article className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Active commitments</span>
                      <strong className={styles.kpiValue}>
                        {scenario.active} / {snapshot.drop.minimum}
                      </strong>
                      <span className={styles.kpiSub}>
                        {scenario.state === "LOCKED"
                          ? `Final: ${economics.capturedCount} · Collected: ${scenario.collectedCount}`
                          : scenario.state === "EXPIRED"
                            ? "Underfilled at cutoff"
                            : "Waiting for minimum"}
                      </span>
                    </article>

                    <article className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Authorised holds</span>
                      <strong className={styles.kpiValue}>
                        {formatInr(scenario.heldPaise)}
                      </strong>
                      <span className={styles.kpiSub}>
                        {scenario.releasedPaise > 0
                          ? `Released: ${formatInr(scenario.releasedPaise)}`
                          : "Holds are never sales"}
                      </span>
                    </article>

                    <article className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>Captured gross</span>
                      <strong className={styles.kpiValue}>
                        {formatInr(economics.grossPaise)}
                      </strong>
                      <span className={styles.kpiSub}>
                        {economics.capturedCount} captured orders
                      </span>
                    </article>

                    <article className={styles.kpiCard}>
                      <span className={styles.kpiLabel}>
                        Est. contribution (simulated)
                      </span>
                      <strong
                        className={`${styles.kpiValue} ${
                          (economics.contributionPaise ?? 0) < 0
                            ? styles.kpiValueNegative
                            : ""
                        }`}
                      >
                        {economics.contributionPaise === null
                          ? "Provisional"
                          : formatInr(economics.contributionPaise)}
                      </strong>
                      <span className={styles.kpiSub}>
                        {economics.marginPercent !== null
                          ? `${economics.marginPercent}% of gross (before fixed costs)`
                          : "Pending capture & trip cost"}
                      </span>
                    </article>
                  </section>

                  <div className={styles.twoCol}>
                    <section className={styles.card}>
                      <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>
                          {snapshot.drop.id} · {snapshot.drop.restaurant}
                        </h2>
                        <span className={statusPillClass(scenario.state)}>
                          {scenario.state}
                        </span>
                      </div>
                      <p className={styles.muted}>
                        {snapshot.drop.gate} · Capacity {snapshot.drop.capacity} ·{" "}
                        {scenario.tripsPaise.length} trip(s)
                      </p>

                      <div
                        className={styles.progressTrack}
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={snapshot.drop.capacity}
                        aria-valuenow={scenario.active}
                        aria-label="Drop commitments progress"
                      >
                        <div
                          className={styles.progressFill}
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>

                      <div className={styles.callout}>{scenario.statusNote}</div>

                      <div className={styles.controlGroup}>
                        <button
                          type="button"
                          className={`${styles.btn} ${styles.btnPrimary}`}
                          onClick={() => setActiveTab("approvals")}
                        >
                          Review {snapshot.proposals.length} pending proposal
                        </button>
                        <button
                          type="button"
                          className={styles.btn}
                          onClick={() => setActiveTab("support")}
                        >
                          Open {snapshot.tickets.length} support tickets
                        </button>
                      </div>
                    </section>

                    <section className={styles.card}>
                      <div className={styles.cardHeader}>
                        <h2 className={styles.cardTitle}>Priority queue</h2>
                        <span className={`${styles.statusPill} ${styles.statusNeutral}`}>
                          Action needed
                        </span>
                      </div>
                      <ul className={styles.list}>
                        <li className={styles.listItem}>
                          <div className={styles.listItemBody}>
                            <p className={styles.listItemTitle}>
                              PROP_002 · South Gate Meals
                            </p>
                            <p className={styles.muted}>
                              Pending review · 10/10 at ₹109 · 1 trip est.
                            </p>
                          </div>
                          <button
                            type="button"
                            className={styles.btn}
                            onClick={() => setActiveTab("approvals")}
                          >
                            Review
                          </button>
                        </li>
                        <li className={styles.listItem}>
                          <div className={styles.listItemBody}>
                            <p className={styles.listItemTitle}>
                              TKT_R01 · Kitchen delay report
                            </p>
                            <p className={styles.muted}>
                              DROP_001 · Possible 10-min packing delay
                            </p>
                          </div>
                          <button
                            type="button"
                            className={styles.btn}
                            onClick={() => {
                              setTicketRoleFilter("RESTAURANT");
                              setSelectedTicketId("TKT_R01");
                              setActiveTab("support");
                            }}
                          >
                            View
                          </button>
                        </li>
                        <li className={styles.listItem}>
                          <div className={styles.listItemBody}>
                            <p className={styles.listItemTitle}>
                              TKT_S01 · Student hold query
                            </p>
                            <p className={styles.muted}>
                              ORDER_01 · Private thread (student only)
                            </p>
                          </div>
                          <button
                            type="button"
                            className={styles.btn}
                            onClick={() => {
                              setTicketRoleFilter("STUDENT");
                              setSelectedTicketId("TKT_S01");
                              setActiveTab("support");
                            }}
                          >
                            View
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
                    <h2 className={styles.cardTitle}>Submitted proposals</h2>
                    <div className={styles.controlGroup}>
                      <label htmlFor="proposal-filter" className={styles.muted}>
                        Status
                      </label>
                      <select
                        id="proposal-filter"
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
                  </div>

                  <div className={styles.calloutNeutral}>
                    Approval tests use a separate proposal (<code>PROP_002</code>) so{" "}
                    <code>DROP_001</code> remains intact. Live publishing is disabled until
                    M2 delivers <code>publishApprovedDrop(tx, proposalId, revision, terms)</code>.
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
                            <td colSpan={6}>No proposals match this filter.</td>
                          </tr>
                        ) : (
                          filteredProposals.map((p) => {
                            const localStatus = simulatedDecision[p.proposalId] ?? p.status;
                            return (
                              <tr key={p.proposalId}>
                                <td data-label="Proposal">
                                  <button
                                    type="button"
                                    className={styles.rowBtn}
                                    onClick={(e) =>
                                      openProposalDrawer(p, e.currentTarget)
                                    }
                                  >
                                    {p.proposalId} (v{p.version}, rev {p.revision})
                                  </button>
                                </td>
                                <td data-label="Kitchen">{p.restaurant}</td>
                                <td data-label="Min / Cap">
                                  {p.minimum} / {p.capacity}
                                </td>
                                <td data-label="Cutoff">{formatIstTime(p.cutoffAt)}</td>
                                <td data-label="Status">
                                  <span className={statusPillClass(localStatus)}>
                                    {localStatus}
                                  </span>
                                </td>
                                <td data-label="Action">
                                  <button
                                    type="button"
                                    className={styles.btn}
                                    onClick={(e) =>
                                      openProposalDrawer(p, e.currentTarget)
                                    }
                                  >
                                    Review terms
                                  </button>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {activeTab === "drops" && (
                <div className={styles.twoCol}>
                  <section className={styles.card}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>
                        {snapshot.drop.id} · {snapshot.drop.restaurant}
                      </h2>
                      <span className={statusPillClass(scenario.state)}>
                        {scenario.state}
                      </span>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Original pickup promise</span>
                      <strong>
                        {formatIstTime(snapshot.drop.pickupStartAt)}–
                        {formatIstTime(snapshot.drop.pickupEndAt)}
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Revised ETA</span>
                      <strong>
                        {snapshot.drop.revisedPickupStartAt
                          ? formatIstTime(snapshot.drop.revisedPickupStartAt)
                          : "None published"}
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Assigned trips</span>
                      <strong>
                        {scenario.tripsPaise.length > 0
                          ? `${scenario.tripsPaise.length} (${formatInr(economics.tripCostPaise)})`
                          : "None"}
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Final / collected count</span>
                      <strong>
                        {economics.capturedCount} final · {scenario.collectedCount} collected
                      </strong>
                    </div>

                    <div className={styles.calloutNeutral}>
                      Operational actions require M2&apos;s authorised endpoints. Reply to a
                      delay ticket never updates ETA automatically.
                    </div>

                    <div className={styles.controlGroup}>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled
                        title="Requires M2 POST /api/v1/core/drops/:id/transition"
                      >
                        Publish ETA update (Pending M2)
                      </button>
                      <button
                        type="button"
                        className={styles.btn}
                        disabled
                        title="Requires M2 POST /api/v1/core/drops/:id/transition"
                      >
                        Simulate arrival (Pending M2)
                      </button>
                    </div>

                    <div style={{ marginTop: 18 }}>
                      <label htmlFor="manual-token" className={styles.muted}>
                        Manual synthetic pickup token (never stored in URL or logs)
                      </label>
                      <div className={styles.controlGroup} style={{ marginTop: 6 }}>
                        <input
                          id="manual-token"
                          type="text"
                          className={styles.input}
                          placeholder="Paste token when camera unavailable"
                          value={manualToken}
                          onChange={(e) => setManualToken(e.target.value)}
                          autoComplete="off"
                        />
                        <button
                          type="button"
                          className={styles.btn}
                          disabled
                          title="Requires M2 POST /api/v1/core/pickups/redeem"
                        >
                          Redeem (Pending M2)
                        </button>
                      </div>
                    </div>
                  </section>

                  <section className={styles.card}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Scoped activity timeline</h2>
                      <span className={`${styles.statusPill} ${styles.statusNeutral}`}>
                        Deduplicated
                      </span>
                    </div>
                    <ul className={styles.list}>
                      {dedupedActivity.map((event) => (
                        <li key={event.id} className={styles.listItem}>
                          <div className={styles.listItemBody}>
                            <p className={styles.listItemTitle}>
                              {event.action} · {event.entityId}
                            </p>
                            <p className={styles.muted}>
                              {event.summary} — {event.actorLabel} (
                              {formatIstTime(event.createdAt)})
                            </p>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              )}

              {activeTab === "support" && (
                <div className={styles.twoCol}>
                  <section className={styles.card}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Ticket queue</h2>
                      <div className={styles.controlGroup}>
                        {(["ALL", "STUDENT", "RESTAURANT"] as const).map((role) => (
                          <button
                            key={role}
                            type="button"
                            className={`${styles.btn} ${
                              ticketRoleFilter === role ? styles.btnPrimary : ""
                            }`}
                            onClick={() => setTicketRoleFilter(role)}
                          >
                            {role === "ALL"
                              ? "All"
                              : role === "STUDENT"
                                ? "Student"
                                : "Restaurant"}
                          </button>
                        ))}
                      </div>
                    </div>

                    <ul className={styles.list}>
                      {filteredTickets.map((t) => (
                        <li key={t.ticketId} className={styles.listItem}>
                          <div className={styles.listItemBody}>
                            <button
                              type="button"
                              className={styles.rowBtn}
                              onClick={() => {
                                setSelectedTicketId(t.ticketId);
                                setReplyNotice(null);
                              }}
                            >
                              {t.ticketId} · {t.subject}
                            </button>
                            <p className={styles.muted}>
                              {t.creatorRole} · {t.orderId ?? t.dropId} · {t.type} ·{" "}
                              {formatIstTime(t.createdAt)}
                            </p>
                          </div>
                          <span className={statusPillClass(t.status)}>{t.status}</span>
                        </li>
                      ))}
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
                          Private thread for {selectedTicket.creatorRole} (
                          {selectedTicket.orderId ?? selectedTicket.dropId}). Never
                          forwarded to other students.
                        </p>

                        {selectedTicket.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`${styles.messageBubble} ${
                              m.authorRole === "ADMIN" ? styles.messageBubbleAdmin : ""
                            }`}
                          >
                            <div className={styles.muted}>
                              <strong>{m.authorRole}</strong> ·{" "}
                              {formatIstTime(m.createdAt)}
                            </div>
                            <div>{m.body}</div>
                          </div>
                        ))}

                        {selectedTicket.type === "DELAY" && (
                          <div className={styles.callout}>
                            Replying to a kitchen delay never changes student ETA
                            automatically. Publish ETA separately through M2 core.
                          </div>
                        )}

                        <label htmlFor="support-reply" className={styles.muted}>
                          Reply (read-only simulation — persistence arrives in M3.3)
                        </label>
                        <textarea
                          id="support-reply"
                          className={styles.textarea}
                          value={draftReply}
                          onChange={(e) => setDraftReply(e.target.value)}
                          placeholder="Draft private reply to requester..."
                        />
                        <div className={styles.controlGroup} style={{ marginTop: 10 }}>
                          <button
                            type="button"
                            className={`${styles.btn} ${styles.btnPrimary}`}
                            onClick={() =>
                              setReplyNotice(
                                "Draft checked locally only. Backend persistence and role scoping arrive in M3.3.",
                              )
                            }
                          >
                            Preview reply (sim only)
                          </button>
                          <button
                            type="button"
                            className={styles.btn}
                            disabled
                            title="Requires M3.3 PATCH /api/v1/ops/tickets/:id"
                          >
                            Resolve (M3.3)
                          </button>
                        </div>
                        {replyNotice && (
                          <p className={styles.muted} style={{ marginTop: 8 }}>
                            {replyNotice}
                          </p>
                        )}
                      </>
                    ) : (
                      <p className={styles.muted}>Select a ticket to inspect its thread.</p>
                    )}
                  </section>
                </div>
              )}

              {activeTab === "economics" && (
                <div className={styles.twoCol}>
                  <section className={styles.card}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>
                        Reconciliation · {scenario.label}
                      </h2>
                      <span className={styles.simBadge}>SIMULATED</span>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Authorised holds (excluded from gross)</span>
                      <strong>{formatInr(economics.heldPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Released holds</span>
                      <strong>{formatInr(scenario.releasedPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Captured gross</span>
                      <strong>{formatInr(economics.grossPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Refunds</span>
                      <strong>{formatInr(economics.refundsPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Net receipts</span>
                      <strong>{formatInr(economics.netReceiptsPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Kitchen settlement</span>
                      <strong>{formatInr(economics.settlementPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Tax (illustrative)</span>
                      <strong>{formatInr(economics.taxPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Payment &amp; support</span>
                      <strong>{formatInr(economics.supportPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Trip costs ({scenario.tripsPaise.length})</span>
                      <strong>{formatInr(economics.tripCostPaise)}</strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Provisional contribution (before fixed costs)</span>
                      <strong>
                        {economics.contributionPaise === null
                          ? "Provisional (missing trip cost)"
                          : formatInr(economics.contributionPaise)}
                      </strong>
                    </div>
                  </section>

                  <section className={styles.card}>
                    <div className={styles.cardHeader}>
                      <h2 className={styles.cardTitle}>Assumptions &amp; funnel</h2>
                      <span className={`${styles.statusPill} ${styles.statusNeutral}`}>
                        Data completeness
                      </span>
                    </div>
                    <div className={styles.calloutNeutral}>
                      <strong>11th meal trip risk:</strong> Under the ₹109 paneer bowl
                      fixture (₹22 margin before fulfillment), a second ₹120 trip turns 10
                      meals from <strong>+₹100</strong> into <strong>−₹20</strong>. An
                      11th meal requiring a second trip yields only <strong>+₹2</strong>.
                    </div>
                    <div className={styles.kvRow}>
                      <span>Rescue exposures → collected conversion</span>
                      <strong>
                        {zeroDenominatorFunnel.status === "INSUFFICIENT_DATA"
                          ? "Insufficient data (0 exposures)"
                          : `${zeroDenominatorFunnel.percent}%`}
                      </strong>
                    </div>
                    <div className={styles.kvRow}>
                      <span>Data source</span>
                      <strong>{economics.dataStatus}</strong>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {selectedProposal && (
        <div
          className={styles.drawerBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="proposal-drawer-title"
        >
          <div className={styles.drawer}>
            <div className={styles.cardHeader}>
              <h2 id="proposal-drawer-title" className={styles.cardTitle}>
                Review {selectedProposal.proposalId}
              </h2>
              <button
                type="button"
                className={styles.btn}
                onClick={closeProposalDrawer}
              >
                Close
              </button>
            </div>
            <p className={styles.muted}>
              {selectedProposal.restaurant} · {selectedProposal.pointLabel} · rev{" "}
              {selectedProposal.revision} / v{selectedProposal.version}
            </p>

            <div style={{ margin: "16px 0" }}>
              <div className={styles.kvRow}>
                <span>Minimum / Capacity</span>
                <strong>
                  {selectedProposal.minimum} / {selectedProposal.capacity}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Cutoff</span>
                <strong>{formatIstTime(selectedProposal.cutoffAt)}</strong>
              </div>
              <div className={styles.kvRow}>
                <span>Pickup window</span>
                <strong>
                  {formatIstTime(selectedProposal.pickupStartAt)}–
                  {formatIstTime(selectedProposal.pickupEndAt)}
                </strong>
              </div>
              <div className={styles.kvRow}>
                <span>Estimated trip cost</span>
                <strong>
                  {selectedProposal.estimatedTripCostPaise === null
                    ? "Unknown (provisional)"
                    : `${formatInr(selectedProposal.estimatedTripCostPaise)} (${selectedProposal.estimatedTripCount} trip)`}
                </strong>
              </div>
            </div>

            {selectedProposal.items.map((item) => (
              <div key={item.mealId} className={styles.calloutNeutral}>
                <strong>{item.name}</strong> ({item.portion})
                <div className={styles.kvRow}>
                  <span>Customer total</span>
                  <strong>{formatInr(item.customerPaise)}</strong>
                </div>
                <div className={styles.kvRow}>
                  <span>Kitchen settlement</span>
                  <strong>{formatInr(item.settlementPaise)}</strong>
                </div>
                <div className={styles.kvRow}>
                  <span>Tax + support</span>
                  <strong>{formatInr(item.taxPaise + item.supportPaise)}</strong>
                </div>
              </div>
            ))}

            {proposalWorstMix && !proposalWorstMix.insufficientData && (
              <div className={styles.callout}>
                <strong>Worst allowed mix at {selectedProposal.minimum} meals:</strong>{" "}
                All {proposalWorstMix.lowestItemName} →{" "}
                {formatInr(proposalWorstMix.contributionPaise)} contribution (
                {proposalWorstMix.viable ? "viable" : "loss risk"}).
              </div>
            )}

            <label htmlFor="review-reason" className={styles.muted}>
              Review reason (required for changes requested or decline)
            </label>
            <textarea
              id="review-reason"
              className={styles.textarea}
              value={reviewReason}
              onChange={(e) => setReviewReason(e.target.value)}
              placeholder="Explain required changes or approval note..."
            />

            <div className={styles.controlGroup} style={{ marginTop: 12 }}>
              <button
                type="button"
                className={`${styles.btn} ${styles.btnPrimary}`}
                disabled={submittingReview}
                onClick={() => handleSimulatedDecision("APPROVED")}
              >
                Approve (sim only)
              </button>
              <button
                type="button"
                className={styles.btn}
                disabled={submittingReview}
                onClick={() => handleSimulatedDecision("CHANGES_REQUESTED")}
              >
                Request changes
              </button>
              <button
                type="button"
                className={styles.btn}
                disabled={submittingReview}
                onClick={() => handleSimulatedDecision("DECLINED")}
              >
                Decline
              </button>
            </div>

            {reviewFeedback && (
              <p role="status" className={styles.muted} style={{ marginTop: 10 }}>
                {reviewFeedback}
              </p>
            )}
          </div>
        </div>
      )}

      <footer className={styles.footer}>
        <div className={styles.container}>
          Simulated fixture data only. Role checks run on the server. Live proposals,
          support persistence, ETA updates, and QR redemption require M2 core integration.
        </div>
      </footer>
    </div>
  );
}
