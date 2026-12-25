// What Transport tells Home: the journey followed, or else the one planned that hasn't left yet. Asked each time Home opens,
// so it asks the Person's own store, and how the routes they take about now run.
import type { HomeAnswer, HomeAsk, HomeLine, HomeNeed } from "@roosterhill/connector";
import type { RouteNow } from "../data";
import { endOf, over } from "../follow/follow";
import type { Journey } from "../journeys/legs";
import { usualNow } from "../load";
import type { Transitous } from "../services/transitous";
import {
  clockOf,
  dayIn,
  goes,
  iconOf,
  isLate,
  line,
  list,
  nameOf,
  PAGE,
  ridesOf,
  trackOf,
  WAYS,
  zone,
} from "./bits";
import { mapPart } from "./map/map-part";
import { bestOf } from "./plan/plans";
import { type Kept, planned, readKept, type Store } from "./read";
import { troubles } from "./saved/routes-area";

/** A plan for later than this isn't the next journey yet. */
const AHEAD_MS = 12 * 3_600_000;

/** The journey to show, where it opens, and whether it is on its way. */
function nextOf(k: Kept, now: Date): { journey: Journey; href: string; follows: boolean } | undefined {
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

/** Home waits no longer than this for how the usual routes run. */
const WAIT_MS = 2500;

/** Trouble on a route the Person takes about now, told only when they open Home. Not while they are on their way. */
async function troubleNow(k: Kept, planner: Transitous, now: Date): Promise<HomeNeed[]> {
  if (k.follow && !over(k.follow, now)) return [];
  const late = new Promise<RouteNow[]>((done) => setTimeout(() => done([]), WAIT_MS));
  const routes = usualNow(planner, k.routes, { now, travel: k.travel }).catch(() => []);
  return troubles(await Promise.race([routes, late])).map(({ route, title, note }) => ({
    title,
    note: `${route}. ${note}`,
    icon: "triangle-alert",
    tone: "bad",
    first: true,
    href: PAGE,
    end: goes("See", PAGE, { kind: "main" }),
  }));
}

export async function transportHome(
  store: Store,
  planner: Transitous,
  { panels }: HomeAsk,
  now = new Date(),
): Promise<HomeAnswer> {
  const k = await readKept(store, now);
  const needs = await troubleNow(k, planner, now);
  return { ...journeyOn(k, panels, now), ...(needs.length ? { needs } : {}) };
}

function journeyOn(k: Kept, panels: HomeAsk["panels"], now: Date): HomeAnswer {
  const begin = { label: "Plan a journey", href: PAGE };
  const next = nextOf(k, now);
  if (!next) return { begin };
  const { journey: j, href, follows } = next;
  const clock = clockOf(j);
  const [ride] = ridesOf(j);
  const left = Date.parse(j.start) <= now.getTime();
  const track = ride && trackOf(ride.mode, ride.from.track)?.toLowerCase();
  const rides = ride
    ? [`${nameOf(ride)} ${clock(ride.from.time)}`, track].filter(Boolean).join(", ")
    : `There at ${clock(j.end)}`;
  const live = ride?.live ? (isLate(ride) ? `, ${ride.delayMin} min late` : ", on time") : "";
  const leave = ride ? `for your ${wayText(ride.mode)}` : "on foot";
  const today = dayIn(new Date(j.start), zone(j)) === dayIn(now, zone(j));
  const its: HomeLine = {
    at: clock(j.start),
    title: left ? `To ${endOf(j)}` : `Leave ${leave}`,
    note: rides,
    icon: ride ? iconOf(ride.mode) : "walk",
    href,
  };
  return {
    begin,
    [today ? "today" : "tomorrow"]: [its],
    panels: panels.includes("journey")
      ? {
          journey: [
            mapPart(k, "home", { journey: j }),
            list(
              line(
                left ? `To ${endOf(j)}, there at ${clock(j.end)}` : `Leave at ${clock(j.start)} ${leave}`,
                {
                  note: rides + live,
                  end: goes(follows ? "Continue" : "Open", href, { kind: "main" }),
                },
              ),
            ),
          ],
        }
      : {},
  };
}

const wayText = (mode: string) =>
  ({ train: "train", metro: "metro", tram: "tram", ship: "ferry" })[iconOf(mode) as string] ?? "bus";
