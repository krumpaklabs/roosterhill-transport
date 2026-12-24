// The Transport page: the map to plan on or the journey followed, the stops and routes kept, and the windows of it all.
import type { Inside, NewPage, NewWindow, Piece } from "@roosterhill/connector";
import { COUNTRIES } from "../countries";
import type { PageData, Soon, StopBoard } from "../data";
import type { Journey } from "../journeys/legs";
import { loadPage, MAX_STOPS } from "../load";
import { type Departure, type Leaves, SOURCES_URL } from "../services/transitous";
import { kindOf, RAIL } from "../stations/lines";
import type { SavedStop } from "../store";
import { clockAt } from "../words";
import { dayIn, does, fare, line, own, sheet } from "./bits";
import { followedNow, followWindows } from "./follow/follow-part";
import { mapPart } from "./map/map-part";
import { asRoute } from "./plan/journey-page";
import {
  countryWindow,
  howWindow,
  placeWindows,
  tellWindow,
  travelSays,
  whenWindow,
} from "./plan/places-windows";
import { bestOf, type Tools } from "./plan/plans";
import { type Kept, planned } from "./read";
import { departureWindow, rideFrom } from "./saved/departure-window";
import { disruptionWindows, routesArea, routeWindow, routeWindows, troubleAreas } from "./saved/routes-area";
import { addStopWindow, boardWindows, keptStopWindows, nearWindow } from "./saved/stop-windows";
import { type StopNow, stopsArea, wanted } from "./saved/stops-area";
import { noticesOf, troubleOf } from "./saved/trouble";

/** Said once when the country's live times are gone, so nobody waits for a train that runs late. */
const FROM_TIMETABLE: Piece = {
  part: "status",
  icon: "triangle-alert",
  children: "No live times now. These are from the timetable.",
};

/** Each kept stop with its lines as the Person wants to see them; a tap opens the vehicle's window. */
function stopsNow(stops: SavedStop[], boards: StopBoard[], soon: Soon[]): StopNow[] {
  // By the stops kept, as their windows are: one whose times can't be asked keeps its place.
  return stops.slice(0, MAX_STOPS).map(({ id, name, show }) => {
    const b = boards.find((x) => x.stop.id === id);
    const lines = soon.flatMap((s, i) => (s.stop.id === id ? [{ ...s, href: `#dep-${i}` }] : []));
    const shown = wanted(lines, show, (d) => kindOf(d.mode));
    return { id, name, tz: b?.tz, show, lines: shown, next: b?.next, lost: !b };
  });
}

/** Where each soon one goes from the Person's stop, for its map and its price. */
const goesOn = (s: Soon) => rideFrom(s.trip, s.first.stop ?? s.stop.name, s.first.time);

async function soonWindows(d: PageData, prices: Tools["prices"]): Promise<NewWindow[]> {
  const rides = d.soon.map(goesOn);
  const trains = rides.filter((r, i): r is Journey => Boolean(r && RAIL.test(d.soon[i]?.first.mode ?? "")));
  if (prices) await prices.price(trains).catch(() => undefined);
  return d.soon.flatMap((s, i) => {
    // Without its run it is looked up at a tap (runWindow).
    if (!s.trip && s.first.tripId) return [];
    const ride = rides[i];
    return departureWindow(
      `dep-${i}`,
      {
        dep: s.first,
        stop: s.stop,
        tz: s.tz,
        trip: s.trip,
        ride,
        price: ride && fare(ride),
        later: s.later.map((l) => clockAt(l.time, s.tz)),
      },
      d.now,
    );
  });
}

/** The vehicle tapped in a list of departures: as that list has it, else as its own run says. */
async function runWindow(
  k: Kept,
  lists: { tz?: string | undefined; departures: Departure[] }[],
  tools: Tools,
) {
  const { run } = k;
  if (!run) return [];
  const { planner, prices, now } = tools;
  const from = lists.find((b) => b.departures.some((d) => d.tripId === run.trip));
  const listed = from?.departures.find((d) => d.tripId === run.trip);
  const trip = await planner.trip(run.trip).catch(() => undefined);
  const ride = rideFrom(trip, run.name, run.time);
  if (prices && ride) await prices.price([ride]).catch(() => undefined);
  const leg = ride?.legs[0];
  const dep: Departure | undefined =
    listed ??
    (leg && {
      stop: run.name,
      line: run.line,
      mode: leg.mode,
      headsign: run.headsign ?? leg.to.name,
      time: leg.from.time,
      scheduled: run.time,
      live: leg.live,
      track: leg.from.track,
      color: leg.color,
      textColor: leg.textColor,
      cancelled: leg.cancelled,
      tripId: run.trip,
    });
  if (!dep)
    return [
      sheet("run", run.line || "Departure", {
        part: "note",
        children: "No times right now. Try again in a moment.",
      }),
    ];
  const same = (d: Departure) =>
    d.line === dep.line && d.headsign === dep.headsign && Date.parse(d.time) > Date.parse(dep.time);
  const tz = from?.tz ?? leg?.from.tz;
  const later = (from?.departures ?? []).filter((d) => same(d) && !d.cancelled).slice(0, 2);
  return [
    departureWindow(
      "run",
      {
        dep,
        stop: { id: run.stop, name: run.name },
        tz,
        trip,
        ride,
        price: ride && fare(ride),
        later: later.map((l) => clockAt(l.time, tz)),
      },
      now,
    ),
  ];
}

/** Whether this country had live times before and has none now; and keeps what it has. */
async function lostLive(k: Kept, boards: StopBoard[], { store }: Tools) {
  const all = boards.flatMap((b) => b.departures);
  if (!k.country || !all.length) return false;
  const live = all.some((d) => d.live);
  const was = k.live[k.country];
  // Once live, always live: without them today, something is wrong.
  if (was === undefined || (live && !was))
    await store.setMemo("live", JSON.stringify({ ...k.live, [k.country]: live }));
  return Boolean(was && !live);
}

const more = (k: Kept, d: PageData): Inside => {
  const wrong = new Set([
    ...noticesOf(d.routes).flatMap((n) => n.routes),
    ...d.routes.filter(troubleOf).map((r) => r.route.name),
  ]).size;
  return [
    line("Disruptions", {
      icon: "triangle-alert",
      note: wrong ? `On ${wrong} of your routes` : "None on your routes",
      href: "#disruptions",
    }),
    line("Close to you", { icon: "map-pin", note: "Stops you can walk to", href: "#near" }),
    { part: "heading", text: "Set up" },
    line("Your routes", { icon: "shopping-bag", note: String(k.routes.length), href: "#routes" }),
    line("Country", { icon: "globe", note: COUNTRIES[k.country ?? ""] ?? "Not chosen", href: "#country" }),
    line("How you travel", { icon: "walk", note: travelSays(k), href: "#how" }),
    line("A journey you follow", { icon: "bell", note: "What to be told on the way", href: "#tell" }),
  ];
};

const FOOT: Piece = {
  part: "note",
  children: [
    "Data: ",
    { part: "words", label: "Transitous", href: SOURCES_URL },
    ", NS. Map: OpenStreetMap.",
  ],
};

/** The map with the journey followed, else to plan on with the plan made last. */
function mapOf(k: Kept, d: PageData): Piece {
  if (d.follow && k.follow) {
    const { journey } = d.follow;
    const kept = k.routes.some((r) => r.to.place === k.plan?.toPlace && r.from.place === k.plan?.fromPlace);
    return mapPart(k, "plan", {
      journey,
      follow: followedNow(d.follow, k.follow.journey, d.notify, d.now, kept || !planned(k)),
    });
  }
  const shown = planned(k) ? k.plan?.journeys[bestOf(k.plan.journeys, d.now)] : undefined;
  return mapPart(k, "plan", { journey: shown });
}

export async function mainPage(k: Kept, tools: Tools): Promise<NewPage> {
  const { store, planner, now, prices } = tools;
  const looksAt = k.board;
  const [d, found] = await Promise.all([
    loadPage(store, planner, now, prices, true),
    looksAt
      ? planner
          .departures(looksAt.id, looksAt.from ? new Date(looksAt.from) : undefined)
          .catch(() => undefined)
      : undefined,
  ]);
  const board = found as Leaves | undefined;
  const [soon, run, timetable] = await Promise.all([
    soonWindows(d, prices),
    runWindow(k, [...d.boards, ...(board ? [board] : [])], tools),
    lostLive(k, d.boards, tools),
  ]);
  const tz = d.boards.find((b) => b.tz)?.tz;
  const today = dayIn(now, tz);
  const stops = stopsNow(k.stops, d.boards, d.soon);
  return {
    look: "new",
    title: "Transport",
    more: more(k, d),
    children: [
      ...(d.follow ? [] : troubleAreas(d.routes)),
      mapOf(k, d),
      ...(d.follow ? [] : [own("near", { list: "near", send: does("board"), card: true })]),
      ...(timetable ? [FROM_TIMETABLE] : []),
      {
        part: "columns",
        kind: "lead",
        columns: [[stopsArea(k, stops, d.boards.length, d)], [routesArea(d.routes, d.down)]],
      },
      FOOT,
      own("country-follows", { on: k.auto, now: k.country ?? "", list: "near", send: does("country") }),
    ],
    windows: [
      ...placeWindows(k),
      whenWindow(k, today),
      howWindow(k),
      countryWindow(k),
      ...soon,
      ...keptStopWindows(k, d.boards, now),
      ...boardWindows(k, board, now),
      ...run,
      addStopWindow(k),
      nearWindow(),
      ...disruptionWindows(d.routes, now, tz),
      ...routeWindows(k.routes),
      routeWindow("route-new", planned(k) ? asRoute(k) : {}),
      tellWindow(k),
      ...(d.follow ? followWindows(d.follow, now) : []),
    ],
  };
}
