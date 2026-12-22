import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  canServeFixtureMode,
  computeBatchEconomics,
  computeConversionRate,
  computeUnitMarginBeforeTripPaise,
  computeWorstAllowedMix,
  deduplicateEvents,
  formatInr,
  formatIstTime,
} from "../../src/server/ops/economics.mjs";

const scenariosJson = JSON.parse(
  readFileSync(
    new URL("../../TriMomo-M3/examples/scenarios.json", import.meta.url),
    "utf8",
  ),
);

describe("M3.1 economics & invariants against scenarios.json", () => {
  it("reconciles every scenario case in TriMomo-M3/examples/scenarios.json", () => {
    for (const s of scenariosJson.cases) {
      const result = computeBatchEconomics(
        scenariosJson.items,
        s.capturedQty,
        s.tripsPaise,
        { heldPaise: s.heldPaise },
      );

      assert.equal(result.grossPaise, s.grossPaise, `${s.id} grossPaise mismatch`);
      assert.equal(
        result.contributionPaise,
        s.contributionPaise,
        `${s.id} contributionPaise mismatch`,
      );
      assert.equal(
        s.active,
        result.capturedCount + s.heldPaise / scenariosJson.items[0].dropTotalPaise,
        `${s.id} active count invariant`,
      );
      assert.ok(s.active <= scenariosJson.drop.capacity, `${s.id} capacity invariant`);
      if (s.state === "EXPIRED") {
        assert.equal(s.releasedPaise, 8 * 10900);
        assert.equal(result.grossPaise, 0);
        assert.equal(result.tripCostPaise, 0);
      }
    }
  });

  it("keeps 9 holds as ₹981 held and ₹0 captured (never counts holds as sales)", () => {
    const waiting = scenariosJson.cases.find((c) => c.id === "waiting");
    const result = computeBatchEconomics(
      scenariosJson.items,
      waiting.capturedQty,
      waiting.tripsPaise,
      { heldPaise: waiting.heldPaise },
    );
    assert.equal(result.heldPaise, 98100);
    assert.equal(result.grossPaise, 0);
    assert.equal(result.capturedCount, 0);
    assert.equal(result.contributionPaise, 0);
    assert.equal(result.marginPercent, null);
  });

  it("computes +₹100 (9.17%) for 1 trip and −₹20 for 2 trips on 10 paneer bowls", () => {
    const oneTrip = computeBatchEconomics(
      scenariosJson.items,
      [10, 0, 0],
      [12000],
    );
    assert.equal(oneTrip.grossPaise, 109000);
    assert.equal(oneTrip.contributionPaise, 10000);
    assert.equal(oneTrip.marginPercent, 9.17);

    const twoTrips = computeBatchEconomics(
      scenariosJson.items,
      [10, 0, 0],
      [12000, 12000],
    );
    assert.equal(twoTrips.contributionPaise, -2000);
    assert.equal(formatInr(twoTrips.contributionPaise), "−₹20");
  });

  it("computes +₹2 contribution when an 11th paneer bowl forces a second ₹120 trip", () => {
    const elevenWithTwoTrips = computeBatchEconomics(
      scenariosJson.items,
      [11, 0, 0],
      [12000, 12000],
    );
    assert.equal(elevenWithTwoTrips.grossPaise, 11 * 10900);
    assert.equal(elevenWithTwoTrips.contributionPaise, 200);
  });

  it("marks contribution provisional when trip cost is unknown", () => {
    const result = computeBatchEconomics(scenariosJson.items, [10, 0, 0], [], {
      unknownTripCost: true,
    });
    assert.equal(result.provisional, true);
    assert.equal(result.contributionPaise, null);
    assert.equal(result.marginPercent, null);
    assert.equal(result.dataStatus, "PROVISIONAL_MISSING_TRIP_COST");
  });

  it("separates refunds from original gross receipts", () => {
    const result = computeBatchEconomics(
      scenariosJson.items,
      [10, 0, 0],
      [12000],
      { refundsPaise: 10900 },
    );
    assert.equal(result.grossPaise, 109000);
    assert.equal(result.refundsPaise, 10900);
    assert.equal(result.netReceiptsPaise, 98100);
    assert.equal(result.contributionPaise, -900);
  });

  it("computes worst allowed mix across proposal items", () => {
    const worst = computeWorstAllowedMix(
      [
        {
          mealId: "M1",
          name: "Paneer Rice Bowl",
          customerPaise: 10900,
          settlementPaise: 7800,
          taxPaise: 500,
          supportPaise: 400,
        },
        {
          mealId: "M2",
          name: "Low Margin Bowl",
          customerPaise: 9900,
          settlementPaise: 8400,
          taxPaise: 500,
          supportPaise: 400,
        },
      ],
      10,
      12000,
    );
    assert.equal(worst.insufficientData, false);
    assert.equal(worst.lowestItemId, "M2");
    assert.equal(worst.unitMarginPaise, 600);
    assert.equal(worst.contributionPaise, -6000);
    assert.equal(worst.viable, false);
  });

  it("guards zero denominators in conversion funnel metrics", () => {
    const empty = computeConversionRate(0, 0);
    assert.equal(empty.status, "INSUFFICIENT_DATA");
    assert.equal(empty.percent, null);

    const valid = computeConversionRate(10, 40);
    assert.equal(valid.status, "OK");
    assert.equal(valid.percent, 25);
  });

  it("deduplicates activity events by id and sorts newest first", () => {
    const deduped = deduplicateEvents([
      { id: "E1", createdAt: "2026-12-21T18:00:00+05:30" },
      { id: "E2", createdAt: "2026-12-21T18:30:00+05:30" },
      { id: "E1", createdAt: "2026-12-21T18:00:00+05:30" },
    ]);
    assert.equal(deduped.length, 2);
    assert.equal(deduped[0].id, "E2");
    assert.equal(deduped[1].id, "E1");
  });

  it("fails closed in production when M2 auth is not connected", () => {
    assert.equal(
      canServeFixtureMode({ nodeEnv: "production", fixtureFlag: "true" }),
      false,
    );
    assert.equal(
      canServeFixtureMode({ nodeEnv: "production", fixtureFlag: "false" }),
      false,
    );
    assert.equal(
      canServeFixtureMode({ nodeEnv: "development", fixtureFlag: "false" }),
      true,
    );
  });

  it("formats INR and IST timestamps cleanly", () => {
    assert.equal(formatInr(98100), "₹981");
    assert.equal(formatInr(109000), "₹1,090");
    assert.equal(formatUnitLabel(), 2200);
    assert.match(formatIstTime("2026-12-21T19:30:00+05:30"), /7:30\s*PM\s*IST/i);
  });
});

function formatUnitLabel() {
  return computeUnitMarginBeforeTripPaise(scenariosJson.items[0]);
}
