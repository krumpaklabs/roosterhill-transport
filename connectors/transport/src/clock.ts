// A clock time as a moment, on the clock of the place it is about.

/** Today's `hh:mm` on the clock of `tz`, as a moment. */
export function clockToday(hhmm: string, tz: string, now: Date): Date {
  const parts = (d: Date) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      })
        .formatToParts(d)
        .map((x) => [x.type, x.value]),
    );
    const at = (k: string) => Number(p[k] ?? 0);
    return Date.UTC(at("year"), at("month") - 1, at("day"), at("hour"), at("minute"));
  };
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const local = new Date(parts(now));
  const wanted = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m);
  // The zone's offset at that moment: the wall clock there minus the moment itself.
  const offset = parts(new Date(wanted)) - wanted;
  return new Date(wanted - offset);
}
