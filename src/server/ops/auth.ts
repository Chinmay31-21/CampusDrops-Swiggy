/**
 * Server-side authorisation guard for /admin and /api/v1/ops/*.
 *
 * FAIL-CLOSED RULE:
 * - Never trust client-supplied role, campusId, or branchId.
 * - Until M2 delivers the real session helper, production builds MUST fail closed.
 * - Fixture preview mode is allowed only in explicit local development/test.
 */

import { canServeFixtureMode } from "./economics.mjs";
import type { ApiErrorEnvelope, OpsSession } from "./types";

export interface OpsAccessDecision {
  allowed: boolean;
  mode: "FIXTURE_DEV" | "FAIL_CLOSED";
  session: OpsSession | null;
  error?: ApiErrorEnvelope;
}

export function evaluateAdminPageAccess(): OpsAccessDecision {
  const fixtureAllowed = canServeFixtureMode({
    nodeEnv: process.env.NODE_ENV,
    fixtureFlag: process.env.OPS_ENABLE_FIXTURE_PREVIEW,
  });

  if (!fixtureAllowed) {
    return {
      allowed: false,
      mode: "FAIL_CLOSED",
      session: null,
      error: {
        error: {
          code: "INTEGRATION_PENDING",
          message:
            "Admin authentication is not yet wired to M2's session helper. Production builds fail closed.",
          retryable: false,
        },
        requestId: "ops-guard-fail-closed",
      },
    };
  }

  return {
    allowed: true,
    mode: "FIXTURE_DEV",
    session: {
      userId: "ADMIN_SIM_01",
      role: "ADMIN",
      campusId: "CAMPUS_001",
      branchId: null,
      verified: true,
    },
  };
}
