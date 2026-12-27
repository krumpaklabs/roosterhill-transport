// What a form of the pages says: a time to plan for, and words typed.
import { ArgError, isDate } from "@roosterhill/connector/args";
import { clockToday } from "@roosterhill/connector/clock";
import type { Transitous } from "../services/transitous";
import { say } from "../words/words";

/**
 * When to plan for: now, or leaving From at or arriving at To by a clock time, read on that stop's own clock (else the
 * other stop's). A time more than an hour gone is tomorrow's, as is one on a `day` that is gone.
 */
export async function whenFrom(
  planner: Transitous,
  fields: { when?: string; time?: string; day?: string },
  now: Date,
  places: { from: string; to: string },
) {
  const { when, time = "", day = "" } = fields;
  if (when !== "leave" && when !== "arrive") return { when: "0", at: now, arriveBy: false, tz: undefined };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ArgError(say("Choose a time."));
  const arriveBy = when === "arrive";
  const [place, other] = arriveBy ? [places.to, places.from] : [places.from, places.to];
  const clock = (p: string) => planner.timeZone(p).catch(() => undefined);
  const tz = (await clock(place)) ?? (await clock(other));
  // A guess would plan for another hour without a word.
  if (!tz) throw new ArgError(say("The time there can't be looked up right now. Try again in a moment."));
  // Noon there is that day everywhere but on a few islands.
  const picked = isDate(day) && clockToday(time, tz, new Date(`${day}T12:00:00Z`));
  if (picked && now.getTime() - picked.getTime() <= 3_600_000)
    return { when, time, at: picked, arriveBy, tz };
  const today = clockToday(time, tz, now);
  const gone = now.getTime() - today.getTime() > 3_600_000;
  const at = gone ? clockToday(time, tz, new Date(now.getTime() + 86_400_000)) : today;
  return { when, time, at, arriveBy, tz };
}

export function field(fields: Record<string, string>, name: string, label: string, most = 100): string {
  const value = (fields[name] ?? "").trim();
  if (!value) throw new ArgError(say("{label} is empty.", { label }));
  if (value.length > most) throw new ArgError(say("{label} is too long.", { label }));
  return value;
}
