"use client";

import { useState, type FormEvent } from "react";
import type { ApiFailure, KitchenRecord, MenuMeal } from "@/contracts/v1";

interface OpsPanelProps {
  records: KitchenRecord[];
  menu: MenuMeal[];
}

type Feedback = { tone: "ok" | "warn"; text: string } | null;

export function OpsPanel({ records, menu }: OpsPanelProps) {
  const [mode, setMode] = useState<"closed" | "proposal" | "ticket">("closed");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  // Proposal draft fields
  const [mealId, setMealId] = useState<string>(menu[0]?.mealId ?? "");
  const [portion, setPortion] = useState<string>(menu[0]?.portion ?? "1 regular bowl");
  const [customerRupees, setCustomerRupees] = useState("109");
  const [settlementRupees, setSettlementRupees] = useState("78");
  const [minimum, setMinimum] = useState("10");
  const [capacity, setCapacity] = useState("15");
  const [notes, setNotes] = useState("");

  // Support / delay report fields
  const [dropId, setDropId] = useState<string>(records[0]?.drop.id ?? "");
  const [ticketType, setTicketType] = useState<"DELAY" | "SUPPORT">("DELAY");
  const [ticketMessage, setTicketMessage] = useState("");

  const activeMealId = mealId || menu[0]?.mealId || "";
  const activeDropId = dropId || records[0]?.drop.id || "";

  async function submitProposal(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    const customerPaise = Math.round(Number(customerRupees) * 100);
    const settlementPaise = Math.round(Number(settlementRupees) * 100);
    try {
      const response = await fetch("/api/v1/ops/proposals", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `proposal-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          mealId: activeMealId,
          portion: portion.trim(),
          customerPaise,
          settlementPaise,
          minimum: Number(minimum),
          capacity: Number(capacity),
          notes: notes.trim() || undefined,
        }),
      });
      if (response.status === 404 || response.status === 501) {
        setFeedback({
          tone: "warn",
          text: `M3 operations API unavailable (HTTP ${response.status}). No proposal was saved. Integrate M3 routes under /api/v1/ops/proposals to enable submission.`,
        });
        return;
      }
      const body = await response.json().catch(() => null) as ApiFailure | { data?: { id?: string } } | null;
      if (!response.ok || (body && "error" in body)) {
        const msg = body && "error" in body ? `${body.error.code}: ${body.error.message}` : `HTTP ${response.status}`;
        setFeedback({ tone: "warn", text: `Proposal submission rejected (${msg}).` });
        return;
      }
      setFeedback({ tone: "ok", text: "Drop proposal submitted to M3 approval queue." });
      setNotes("");
    } catch {
      setFeedback({ tone: "warn", text: "Could not reach /api/v1/ops/proposals. Check the server and retry." });
    } finally {
      setSubmitting(false);
    }
  }

  async function submitTicket(event: FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/ops/tickets", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `ticket-${crypto.randomUUID()}`,
        },
        body: JSON.stringify({
          dropId: activeDropId || null,
          type: ticketType,
          message: ticketMessage.trim(),
        }),
      });
      if (response.status === 404 || response.status === 501) {
        setFeedback({
          tone: "warn",
          text: `M3 support API unavailable (HTTP ${response.status}). No ${ticketType.toLowerCase()} report was saved. ETA updates and tickets require M3 integration (/api/v1/ops/tickets).`,
        });
        return;
      }
      const body = await response.json().catch(() => null) as ApiFailure | { data?: { id?: string } } | null;
      if (!response.ok || (body && "error" in body)) {
        const msg = body && "error" in body ? `${body.error.code}: ${body.error.message}` : `HTTP ${response.status}`;
        setFeedback({ tone: "warn", text: `Report rejected (${msg}).` });
        return;
      }
      setFeedback({ tone: "ok", text: `${ticketType === "DELAY" ? "Delay report" : "Support ticket"} sent to M3 operations.` });
      setTicketMessage("");
    } catch {
      setFeedback({ tone: "warn", text: "Could not reach /api/v1/ops/tickets. Check the server and retry." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="kitchen-card p-5 sm:p-6" aria-labelledby="ops-actions-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="ops-actions-heading" className="text-lg font-bold">Proposals &amp; operations support</h2>
          <p className="mt-1 text-sm text-[var(--k-muted)]">
            Submits directly to M3 APIs (<code className="text-xs">/api/v1/ops/*</code>). Trip cost estimates remain proposal-only; ETA revisions are unsupported in M2 core.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-pressed={mode === "proposal"}
            onClick={() => { setMode(mode === "proposal" ? "closed" : "proposal"); setFeedback(null); }}
            className="kitchen-btn kitchen-btn-ghost kitchen-tab"
          >
            Propose drop
          </button>
          <button
            type="button"
            aria-pressed={mode === "ticket"}
            onClick={() => { setMode(mode === "ticket" ? "closed" : "ticket"); setFeedback(null); }}
            className="kitchen-btn kitchen-btn-ghost kitchen-tab"
          >
            Report delay / support
          </button>
        </div>
      </div>

      {feedback ? (
        <p
          role="status"
          className="mt-4 rounded-xl px-4 py-3 text-sm font-medium"
          style={{
            background: feedback.tone === "ok" ? "var(--k-green-bg)" : "var(--k-amber-bg)",
            color: feedback.tone === "ok" ? "var(--k-green-ink)" : "var(--k-amber-ink)",
          }}
        >
          {feedback.text}
        </p>
      ) : null}

      {mode === "proposal" ? (
        <form onSubmit={event => void submitProposal(event)} className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-medium">
            Menu meal
            <select
              className="kitchen-input mt-1"
              value={activeMealId}
              onChange={event => {
                const next = menu.find(item => item.mealId === event.target.value);
                setMealId(event.target.value);
                if (next) setPortion(next.portion);
              }}
              required
            >
              {menu.length === 0 ? <option value="">No active branch meals</option> : null}
              {menu.map(item => (
                <option key={item.mealId} value={item.mealId}>{item.name}</option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Portion
            <input className="kitchen-input mt-1" value={portion} onChange={event => setPortion(event.target.value)} required />
          </label>
          <label className="text-sm font-medium">
            Proposed customer price (₹ all-in)
            <input className="kitchen-input mt-1" type="number" min="1" step="0.01" value={customerRupees} onChange={event => setCustomerRupees(event.target.value)} required />
          </label>
          <label className="text-sm font-medium">
            Requested kitchen settlement (₹)
            <input className="kitchen-input mt-1" type="number" min="0" step="0.01" value={settlementRupees} onChange={event => setSettlementRupees(event.target.value)} required />
          </label>
          <label className="text-sm font-medium">
            Minimum orders
            <input className="kitchen-input mt-1" type="number" min="1" max="500" value={minimum} onChange={event => setMinimum(event.target.value)} required />
          </label>
          <label className="text-sm font-medium">
            Capacity
            <input className="kitchen-input mt-1" type="number" min="1" max="500" value={capacity} onChange={event => setCapacity(event.target.value)} required />
          </label>
          <label className="text-sm font-medium sm:col-span-2 lg:col-span-3">
            Notes for admin review
            <input className="kitchen-input mt-1" placeholder="Optional prep lead-time or packaging note" value={notes} onChange={event => setNotes(event.target.value)} maxLength={240} />
          </label>
          <div className="sm:col-span-2 lg:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setMode("closed")} className="kitchen-btn kitchen-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting || !activeMealId} className="kitchen-btn kitchen-btn-primary disabled:opacity-50">
              {submitting ? "Submitting…" : "Send proposal to admin"}
            </button>
          </div>
        </form>
      ) : null}

      {mode === "ticket" ? (
        <form onSubmit={event => void submitTicket(event)} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Related drop
            <select className="kitchen-input mt-1" value={activeDropId} onChange={event => setDropId(event.target.value)}>
              {records.length === 0 ? <option value="">General branch inquiry</option> : null}
              {records.map(record => (
                <option key={record.drop.id} value={record.drop.id}>
                  Drop {record.drop.id.slice(0, 8)} · {record.drop.gate} ({record.drop.status})
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            Type
            <select className="kitchen-input mt-1" value={ticketType} onChange={event => setTicketType(event.target.value as "DELAY" | "SUPPORT")}>
              <option value="DELAY">Kitchen delay report</option>
              <option value="SUPPORT">General support request</option>
            </select>
          </label>
          <label className="text-sm font-medium sm:col-span-2">
            Message
            <textarea
              className="kitchen-input mt-1 min-h-24"
              placeholder="Describe the delay estimate or operational question for admin"
              value={ticketMessage}
              onChange={event => setTicketMessage(event.target.value)}
              maxLength={500}
              required
            />
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setMode("closed")} className="kitchen-btn kitchen-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting || !ticketMessage.trim()} className="kitchen-btn kitchen-btn-primary disabled:opacity-50">
              {submitting ? "Sending…" : "Send report to admin"}
            </button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
