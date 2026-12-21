import test from "node:test";
import assert from "node:assert/strict";
import { formatPaise, withinBudget } from "../src/lib/money.ts";
import { formatIST } from "../src/lib/time.ts";

test("the all-in limit is inclusive down to one paisa", () => {
  assert.deepEqual([9900, 10900, 11000, 11001].filter(p => withinBudget(p, 11000)),
    [9900, 10900, 11000]);
  assert.equal(withinBudget(11001, null), true);
  assert.equal(withinBudget(9900, 9000), false);
});

test("INR display preserves paise and rejects invalid amounts", () => {
  assert.equal(formatPaise(10900), "₹109");
  assert.equal(formatPaise(11001), "₹110.01");
  assert.equal(formatPaise(109000), "₹1,090");
  for (const value of [-1, 1.5, NaN]) assert.throws(() => formatPaise(value), RangeError);
});

test("IST is independent of the device timezone", () => {
  assert.equal(formatIST("2026-12-16T14:00:00Z"), "19:30");
  assert.equal(formatIST("2026-12-16T18:30:00Z"), "00:00");
  assert.throws(() => formatIST("2026-12-16T14:00:00"), RangeError);
});
