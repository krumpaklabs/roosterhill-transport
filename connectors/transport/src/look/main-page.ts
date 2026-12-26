// The Transport page: the map to plan on or the journey followed, the stops and destinations kept, and the windows of it all.
import type { DrawnPage, DrawnWindow, Inside, Piece } from "@roosterhill/connector";
import { countrySaid } from "../countries";
import type { PageData, Soon, StopBoard } from "../data";
import type { Journey } from "../journeys/legs";
import { loadPage, MAX_STOPS } from "../load";
import { type Departure, type Leaves, SOURCES_URL } from "../services/transitous";
import { kindOf, RAIL } from "../stations/lines";
import type { SavedStop } from "../store";
import { say } from "../words/words";
import { clockAt, isHere } from "../words/written";
import { dayIn, does, fare, line, own, sheet } from "./bits";
import { followedNow, followWindows } from "./follow/follow-part";
import { mapPart } from "./map/map-part";
import {
  countryWindow,
  howWindow,
  placeWindows,
  tellWindow,
  travelSays,
  whenWindow,
} from "./plan/places-windows";
import { bestOf, type Tools } from "./plan/plans";
import { freshOf, type Kept, planned } from "./read";
import { addStopWindow, nearWindow } from "./saved/add-stop";
import { departureWindow, rideFrom } from "./saved/departure-window";
import { destinationsArea, destinationWindow, destinationWindows, fromHere } from "./saved/destinations-area";
import { disruptionWindows } from "./saved/disruptions";
import { boardWindows, keptStopWindows } from "./saved/stop-windows";
import { type StopNow, stopsArea, wanted } from "./saved/stops-area";

/** Said once when the country's live times are gone, so nobody waits for a train that runs late. */
const FROM_TIMETABLE: Piece = {
  part: "status",
  icon: "triangle-alert",
  get children() {
    return say("No live times now. These are from the timetable.");
  },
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

async function soonWindows(d: PageData, prices: Tools["prices"]): Promise<DrawnWindow[]> {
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
      sheet("run", run.line || say("Departure"), {
        part: "note",
        children: say("No times right now. Try again in a moment."),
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

const more = (k: Kept): Inside => [
  line(say("Disruptions"), {
    icon: "triangle-alert",
    note: say("On the way to your destinations"),
    send: does("disruptions", fromHere(k)),
  }),
  line(say("Close to you"), { icon: "map-pin", note: say("Stops you can walk to"), href: "#near" }),
  { part: "heading", text: say("Set up") },
  line(say("Your destinations"), {
    icon: "map-pin",
    note: String(k.destinations.length),
    href: "#destinations",
  }),
  line(say("Country"), {
    icon: "globe",
    note: k.country ? countrySaid(k.country) : say("Not chosen"),
    href: "#country",
  }),
  line(say("How you travel"), { icon: "walk", note: travelSays(k), href: "#how" }),
  line(say("A journey you follow"), { icon: "bell", note: say("What to be told on the way"), href: "#tell" }),
];

const foot = (): Piece => ({
  part: "note",
  children: [
    say("Data: "),
    { part: "words", label: "Transitous", href: SOURCES_URL },
    `, NS. ${say("Map: {source}.", { source: "OpenStreetMap" })}`,
  ],
});

/** The map with the journey followed, else to plan on with the plan made last. */
function mapOf(k: Kept, d: PageData): Piece {
  if (d.follow && k.follow) {
    const { journey } = d.follow;
    const kept = k.destinations.some((d) => d.to.place === k.plan?.toPlace);
    return mapPart(k, "plan", {
      journey,
      follow: followedNow(d.follow, k.follow.journey, d.notify, d.now, kept || !planned(k)),
    });
  }
  const shown =
    planned(k) && freshOf(k.draft, d.now) === k.draft
      ? k.plan?.journeys[bestOf(k.plan.journeys, d.now)]
      : undefined;
  return mapPart(k, "plan", { journey: shown, now: d.now });
}

export async function mainPage(k: Kept, tools: Tools): Promise<DrawnPage> {
  const { store, planner, now, prices } = tools;
  const looksAt = k.board;
  const [d, found] = await Promise.all([
    loadPage(store, planner, now),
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
    title: say("Transport"),
    more: more(k),
    children: [
      mapOf(k, d),
      ...(d.follow ? [] : [own("near", { list: "near", send: does("board"), card: true })]),
      ...(timetable ? [FROM_TIMETABLE] : []),
      {
        part: "columns",
        kind: "lead",
        columns: [[stopsArea(k, stops, d.boards.length, d)], [destinationsArea(k)]],
      },
      foot(),
      own("country-follows", { on: k.auto, now: k.country ?? "", list: "near", send: does("country") }),
    ],
    windows: [
      ...placeWindows(k),
      whenWindow(k, today, true),
      howWindow(k),
      countryWindow(k),
      ...soon,
      ...keptStopWindows(k, d.boards, now),
      ...boardWindows(k, board, now),
      ...run,
      addStopWindow(k),
      nearWindow(),
      ...disruptionWindows(k, now, tz),
      ...destinationWindows(k),
      destinationWindow(
        "destination-new",
        planned(k) && k.draft.to && !isHere(k.draft.to.name) ? { to: k.draft.to } : {},
      ),
      tellWindow(k.quiet),
      ...(d.follow ? followWindows(d.follow, now) : []),
    ],
  };
}
