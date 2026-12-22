export const PROPOSAL_DECISIONS: readonly ["APPROVED", "CHANGES_REQUESTED", "DECLINED"];
export const TICKET_TYPES: readonly [
  "HOLD_QUERY",
  "DELAY",
  "PICKUP_ISSUE",
  "QUALITY",
  "CANCELLATION",
  "SUPPORT",
  "OTHER",
];
export const TICKET_UPDATE_STATUSES: readonly ["ACKNOWLEDGED", "RESOLVED"];

export function validateProposalTerms(input: unknown):
  | { ok: true }
  | { ok: false; message: string };

export function validateProposalDecision(input: unknown):
  | { ok: true; reason: string }
  | { ok: false; message: string };

export function validateTicketCreation(input: unknown):
  | {
      ok: true;
      orderId: string | null;
      dropId: string | null;
      message: string;
      subject: string;
    }
  | { ok: false; message: string };

export function validateTicketStatusTransition(
  currentStatus: string,
  nextStatus: string,
  resolution?: string,
): { ok: true; resolution: string } | { ok: false; message: string };
