const clock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

export function formatIST(instant: string) {
  if (!/(Z|[+-]\d\d:\d\d)$/.test(instant)) throw new RangeError("Missing timezone");
  return clock.format(new Date(instant));
}
