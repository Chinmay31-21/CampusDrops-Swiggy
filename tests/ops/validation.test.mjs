import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  validateProposalDecision,
  validateProposalTerms,
  validateTicketCreation,
  validateTicketStatusTransition,
} from "../../src/server/ops/validation.mjs";

const validProposal = {
  minimum: 10,
  capacity: 10,
  cutoffAt: "2026-12-21T19:30:00+05:30",
  pickupStartAt: "2026-12-21T20:00:00+05:30",
  pickupEndAt: "2026-12-21T20:15:00+05:30",
  items: [
    {
      mealId: "MEAL_001",
      portion: "1 regular bowl",
      customerPaise: 10900,
      settlementPaise: 7800,
    },
  ],
};

describe("M3 proposal & ticket validators", () => {
  it("accepts a valid proposal payload", () => {
    assert.deepEqual(validateProposalTerms(validProposal), { ok: true });
  });

  it("rejects inverted window, capacity < minimum, duplicate meals, or settlement > customer", () => {
    assert.equal(validateProposalTerms({ ...validProposal, capacity: 9 }).ok, false);
    assert.equal(
      validateProposalTerms({
        ...validProposal,
        cutoffAt: "2026-12-21T20:05:00+05:30",
      }).ok,
      false,
    );
    assert.equal(
      validateProposalTerms({
        ...validProposal,
        items: [validProposal.items[0], validProposal.items[0]],
      }).ok,
      false,
    );
    assert.equal(
      validateProposalTerms({
        ...validProposal,
        items: [{ ...validProposal.items[0], settlementPaise: 12000 }],
      }).ok,
      false,
    );
  });

  it("requires a reason for CHANGES_REQUESTED and DECLINED decisions", () => {
    assert.equal(
      validateProposalDecision({ expectedVersion: 1, decision: "CHANGES_REQUESTED", reason: "  " }).ok,
      false,
    );
    assert.equal(
      validateProposalDecision({ expectedVersion: 1, decision: "DECLINED" }).ok,
      false,
    );
    assert.equal(
      validateProposalDecision({ expectedVersion: 1, decision: "CHANGES_REQUESTED", reason: "Confirm portion." }).ok,
      true,
    );
    assert.equal(
      validateProposalDecision({ expectedVersion: 1, decision: "APPROVED" }).ok,
      true,
    );
  });

  it("requires exactly one of orderId or dropId on ticket creation", () => {
    assert.equal(
      validateTicketCreation({ type: "HOLD_QUERY", message: "Hello?" }).ok,
      false,
    );
    assert.equal(
      validateTicketCreation({ orderId: "O1", dropId: "D1", type: "HOLD_QUERY", message: "Hello?" }).ok,
      false,
    );
    const okStudent = validateTicketCreation({
      orderId: "ORDER_01",
      type: "HOLD_QUERY",
      message: "When is my payment collected?",
    });
    assert.equal(okStudent.ok, true);
    assert.equal(okStudent.orderId, "ORDER_01");
    assert.equal(okStudent.dropId, null);
  });

  it("requires a public resolution message when resolving a ticket", () => {
    assert.equal(validateTicketStatusTransition("OPEN", "ACKNOWLEDGED").ok, true);
    assert.equal(validateTicketStatusTransition("ACKNOWLEDGED", "ACKNOWLEDGED").ok, false);
    assert.equal(validateTicketStatusTransition("ACKNOWLEDGED", "RESOLVED", "").ok, false);
    assert.equal(
      validateTicketStatusTransition("ACKNOWLEDGED", "RESOLVED", "Payment timing explained.").ok,
      true,
    );
    assert.equal(validateTicketStatusTransition("RESOLVED", "RESOLVED", "Again").ok, false);
  });
});
