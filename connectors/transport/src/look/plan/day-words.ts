// The day of a journey, said wherever only its times would leave it open: a time that is gone today is planned for tomorrow.
import { datesIn } from "@roosterhill/connector/words";
import type { Draft } from "../../data";
import type { Journey } from "../../journeys/legs";
import { say } from "../../words/words";
import { dayIn, zone } from "../bits";

const DAY_MS = 86_400_000;
const shortDay = datesIn({ day: "numeric", month: "short", timeZone: "UTC" });
const weekday = datesIn({ weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const noon = (day: string) => new Date(`${day}T12:00:00Z`);

/** Whether a journey is one of today (or under way) or of tomorrow, on its own clock; undefined on a later day. */
export function nearDay(j: Journey, now: Date): "today" | "tomorrow" | undefined {
  const [tz, day] = [zone(j), dayIn(new Date(j.start), zone(j))];
  if (day <= dayIn(now, tz)) return "today";
  return day === dayIn(new Date(now.getTime() + DAY_MS), tz) ? "tomorrow" : undefined;
}

/** "Tomorrow" or "Thu 7 Jan"; nothing for a journey of today, or one under way. */
export function dayOf(j: Journey, now: Date): string | undefined {
  const near = nearDay(j, now);
  if (near === "today") return undefined;
  return near ? say("Tomorrow") : weekday.format(noon(dayIn(new Date(j.start), zone(j))));
}

/** "Now", "Leave 08:00", "Arrive 09:00, 26 Dec". */
export function whenSays({ when, time, day }: Pick<Draft, "when" | "time" | "day">, today: string) {
  if (when === "0" || !time) return say("Now");
  const at = day && day > today ? `${time}, ${shortDay.format(noon(day))}` : time;
  return when === "arrive" ? say("Arrive {clock}", { clock: at }) : say("Leave {time}", { time: at });
}
