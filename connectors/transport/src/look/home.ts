// What Transport tells Home: the journey followed, or else the one planned that hasn't left yet. Asked each time Home opens,
// so it asks only the Person's own store.
import type { HomeAnswer, HomeAsk, HomeLine } from "@roosterhill/connector";
import { endOf, over } from "../follow/follow";
import type { Journey } from "../journeys/legs";
import { say } from "../words/words";
import { clockOf, goes, iconOf, isLate, line, list, nameOf, PAGE, ridesOf, trackOf, WAYS } from "./bits";
import { mapPart } from "./map/map-part";
import { dayOf, nearDay } from "./plan/day-words";
import { bestOf } from "./plan/plans";
import { type Kept, planned, readKept, type Store } from "./read";

/** A plan for later than this isn't the next journey yet. */
const AHEAD_MS = 12 * 3_600_000;

/** The journey to show, where it opens, and whether it is on its way. */
export function nextOf(k: Kept, now: Date): { journey: Journey; href: string; follows: boolean } | undefined {
  const { follow, plan } = k;
  if (follow && !over(follow, now))
    return { journey: follow.ran ?? follow.journey, href: PAGE, follows: true };
  if (!plan || !planned(k)) return undefined;
  const journey = plan.journeys[bestOf(plan.journeys, now)];
  const wait = journey ? Date.parse(journey.start) - now.getTime() : -1;
  return journey && wait > 0 && wait < AHEAD_MS
    ? { journey, href: `${WAYS.replace("/ways", "")}/way-${plan.journeys.indexOf(journey)}`, follows: false }
    : undefined;
}

/** What is ridden first: "Sprinter 08:12, track 4"; on foot all the way, when they are there. */
export function ridesSay(j: Journey): string {
  const clock = clockOf(j);
  const [ride] = ridesOf(j);
  if (!ride) return say("There at {clock}", { clock: clock(j.end) });
  const track = trackOf(ride.mode, ride.from.track)?.toLowerCase();
  return [`${nameOf(ride)} ${clock(ride.from.time)}`, track].filter(Boolean).join(", ");
}

export async function transportHome(
  store: Store,
  { panels }: HomeAsk,
  now = new Date(),
): Promise<HomeAnswer> {
  const k = await readKept(store, now);
  const begin = { label: say("Plan a journey"), href: PAGE };
  const next = nextOf(k, now);
  if (!next) return { begin };
  const { journey: j, href, follows } = next;
  const clock = clockOf(j);
  const [ride] = ridesOf(j);
  const left = Date.parse(j.start) <= now.getTime();
  const rides = ridesSay(j);
  const live = ride?.live
    ? [isLate(ride) ? say("{n} min late", { n: ride.delayMin ?? 0 }) : say("on time")]
    : [];
  const leave = ride ? forYour(ride.mode) : say("on foot");
  const near = nearDay(j, now);
  const its: HomeLine = {
    at: clock(j.start),
    title: left ? say("To {end}", { end: endOf(j) }) : say("Leave {leave}", { leave }),
    note: rides,
    icon: ride ? iconOf(ride.mode) : "walk",
    href,
  };
  return {
    begin,
    ...(near ? { [near]: [its] } : {}),
    panels: panels.includes("journey")
      ? {
          journey: [
            mapPart(k, "home", { journey: j }),
            list(
              line(
                left
                  ? say("To {end}, there at {clock}", { end: endOf(j), clock: clock(j.end) })
                  : say("Leave at {clock} {leave}", { clock: clock(j.start), leave }),
                {
                  note: [dayOf(j, now), rides, ...live].filter(Boolean).join(", "),
                  end: goes(follows ? say("Continue") : say("Open"), href, { kind: "main" }),
                },
              ),
            ),
          ],
        }
      : {},
  };
}

const FOR: Record<string, () => string> = {
  train: () => say("for your train"),
  metro: () => say("for your metro"),
  tram: () => say("for your tram"),
  ship: () => say("for your ferry"),
};
const forYour = (mode: string) => FOR[iconOf(mode)]?.() ?? say("for your bus");
