export function formatPaise(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new RangeError("Invalid paise");
  const fraction = paise % 100;
  return "₹" + Math.floor(paise / 100).toLocaleString("en-IN") +
    (fraction ? "." + String(fraction).padStart(2, "0") : "");
}

export function withinBudget(totalPaise: number, limitPaise: number | null) {
  return limitPaise === null || totalPaise <= limitPaise;
}
