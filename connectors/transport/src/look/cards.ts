// Transport's answers as cards in the chat. What a button says for the Person is in plain words, never a stop's code, and
// a name in it is one they or their assistant used, never one that only an operator wrote.

import type { DrawnCard, Piece } from "@roosterhill/connector";
import type { TransportOwn } from "@roosterhill/connector/own/transport";
import type { RouteNow, StopBoard } from "../data";
import { endOf } from "../follow/follow";
import type { Journey, Leg } from "../journeys/legs";
import type { Departure } from "../services/transitous";
import { type Leaving, linesOf } from "../stations/station";
import { modesText, shortName } from "../words";
import { clockOf, isSpot, long, nameOf, own, PAGE, ridesOf, trackOf, zone } from "./bits";
import { stepRows } from "./plan/journey-page";
import { fastestOf, wayRow } from "./plan/ways-list";
import { departureRow, kindsOf } from "./saved/stops-area";
import { ridesIn, troubleOf } from "./saved/trouble";

const ask = (label: string, words: string, look: { icon?: string; main?: boolean } = {}): Piece => ({
  part: "button",
  label,
  ask: words,
  ...(look.icon ? { icon: look.icon } : {}),
  ...(look.main ? { kind: "main" as const } : {}),
});
const OPEN: Piece = { part: "button", label: "Open Transport", kind: "main", href: PAGE };

/** A place as someone says it: words, not a stop's id or a spot on the map. */
const SAID = /^[\p{L}\p{N}][\p{L}\p{N} .,'’()/-]{1,59}$/u;
const said = (place: string) => (SAID.test(place) && !isSpot(place) ? shortName(place) : undefined);
const toward = (place: string) => (said(place) ? ` to ${said(place)}` : "");

/** What was asked: the places in the words used, and as they are called. */
export type Asked = { from: string; to: string; fromName: string; toName: string };

/** "home", else the place by its name. */
const fromSays = (a: Asked) => (/^home$/i.test(a.fromName) ? "home" : shortName(a.fromName));

/** Ways in a card: the rest is a tap on Later ones. */
const WAYS = 3;

const followFirst = (a: Asked, j: Journey, label: string, icon?: string) =>
  ask(label, `Follow the ${clockOf(j)(j.start)} journey${toward(a.to)}.`, {
    main: true,
    ...(icon ? { icon } : {}),
  });

const laterOnes = (a: Asked, last: Journey) =>
  ask("Later ones", `Show later ones${toward(a.to)}, after ${clockOf(last)(last.start)}.`);

/** One journey: when to leave, its way, and its steps. */
export function journeyCard(
  a: Asked,
  j: Journey,
  saved: boolean,
  map: Omit<TransportOwn["sketch"], "label">,
): DrawnCard {
  const home = said(a.from);
  return {
    title: `Leave at ${clockOf(j)(j.start)}`,
    note: `To ${shortName(a.toName)}, ${long(j.minutes)}`,
    children: [
      ...(map.ways.length ? [own("sketch", { ...map, label: `The way to ${shortName(a.toName)}` })] : []),
      stepRows(j, home ?? shortName(a.fromName)),
    ],
    foot: [
      laterOnes(a, j),
      ...(saved ? [] : [ask("Save this route", `Save this route${toward(a.to)}.`, { icon: "heart" })]),
      followFirst(a, j, "Follow", "play"),
    ],
  };
}

/** A journey followed from now on: what to do is on the page, and what changes comes to the phone. */
export function followedCard(a: Asked, j: Journey): DrawnCard {
  return {
    title: `Leave at ${clockOf(j)(j.start)}`,
    note: `You follow this journey to ${shortName(a.toName)}`,
    children: stepRows(j, said(a.from) ?? shortName(a.fromName)),
    foot: OPEN,
  };
}

/** All ways found: a tap on one asks for it. */
export function waysCard(a: Asked, found: Journey[], when: string | undefined): DrawnCard {
  const journeys = found.slice(0, WAYS);
  const fastest = fastestOf(journeys);
  const [first] = journeys;
  const last = journeys.at(-1);
  return {
    title: `To ${shortName(a.toName)}`,
    note: `From ${fromSays(a)}, ${when ?? "now"}`,
    children: own("ways", {
      rows: journeys.map((j, i) =>
        wayRow(j, { ask: `Show the ${clockOf(j)(j.start)} journey${toward(a.to)}.`, fastest: i === fastest }),
      ),
    }),
    foot: first && last ? [laterOnes(a, last), followFirst(a, first, "Follow the first")] : [OPEN],
  };
}

export const noWayCard = (a: Asked): DrawnCard => ({
  title: `To ${shortName(a.toName)}`,
  note: `From ${fromSays(a)}`,
  children: {
    part: "blank",
    icon: "bus",
    title: "No journey found",
    note: "Try another time or a stop nearby.",
    children: ask("Tomorrow morning", `How do I get there tomorrow morning?`, { main: true }),
  },
});

type Here = { id: string; name: string; tz?: string | undefined; departures: Departure[] };
const TRAINS = 4;

/** What leaves from a stop: each train by itself, the rest by where it goes next. */
export function departuresCard(stop: Here, asked: string, saved: boolean, now: Date): DrawnCard {
  const lines: Leaving[] = linesOf(stop.departures, now);
  const { kinds, live } = kindsOf(stop, lines, now);
  const trains = kinds[0]?.label === "Train" && kinds.length === 1;
  const place = said(asked) ?? "this stop";
  return {
    title: shortName(stop.name),
    note: live ? "Live" : kinds.length ? "From the timetable" : "Nothing leaves here soon",
    children: trains
      ? own("departures", {
          rows: lines.slice(0, TRAINS).map((l) => {
            const { after: _, send: __, ...row } = departureRow(l.first, stop, now);
            return row;
          }),
        })
      : own("station", { id: "stop", kinds }),
    foot: [
      ask("Plan a journey", `Plan a journey from ${place}.`, { icon: "search" }),
      saved
        ? OPEN
        : ask("Save this stop", `Save ${place} as one of my stops.`, { icon: "heart", main: true }),
    ],
  };
}

/** A stop just saved, with what leaves next. */
export function savedStopCard(stop: Here, now: Date): DrawnCard {
  const lines = linesOf(stop.departures, now).slice(0, 2);
  const name = shortName(stop.name);
  const numbers = [...new Set(stop.departures.filter((d) => /^\d/.test(d.line)).map((d) => d.line))]
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
    .slice(0, 6);
  const kinds = modesText(stop.departures.map((d) => d.mode));
  const note = [kinds, numbers.join(", ").replace(/, ([^,]+)$/, " and $1")].filter(Boolean).join(" ");
  return {
    title: `${name} saved`,
    ...(note ? { note } : {}),
    children: lines.length
      ? own("departures", {
          rows: lines.map((l) => {
            const { after: _, send: __, ...row } = departureRow(l.first, stop, now);
            return row;
          }),
        })
      : { part: "note", children: "Nothing leaves here soon." },
    foot: [
      ask("Undo", `Take ${said(stop.name) ? name : "that stop"} off my stops again.`, { icon: "undo-2" }),
      OPEN,
    ],
  };
}

const EMPTY: DrawnCard = {
  title: "Your stops",
  children: {
    part: "blank",
    icon: "bus",
    title: "No stops yet",
    note: "Name one and your assistant saves it.",
    children: { part: "button", label: "Add a stop", kind: "main", href: `${PAGE}#add-stop` },
  },
};

/** A ride within a sentence, "metro 50" or "Intercity": only a kind of transport loses its capital. */
const inLine = (l: Leg) => nameOf(l).replace(/^[A-Z][a-z]+ (?=\S*\d)/, (kind) => kind.toLowerCase());

/** A kept route in trouble: what else goes there. */
function troubleCard({ route, journey, all }: RouteNow, title: string): DrawnCard {
  const j = journey as Journey;
  const others = (all ?? [])
    .filter((o) => o !== j && !o.legs.some((l) => l.cancelled) && ridesOf(o).length)
    .slice(0, 2);
  const slower = (o: Journey) => o.minutes - j.minutes;
  const names = (o: Journey) => ridesOf(o).map(inLine).join(" and ");
  const [first] = others;
  return {
    title,
    note: `Your route ${route.name}`,
    children: others.length
      ? own("departures", {
          rows: others.map((o, i) => {
            const [ride] = ridesOf(o);
            const row = departureRow(asDeparture(o), { id: "", tz: zone(o) }, new Date(Date.parse(o.start)));
            const track = ride && trackOf(ride.mode, ride.from.track)?.toLowerCase();
            const by = slower(o);
            return {
              mark: row.mark,
              to: `${i ? "Or" : "Take the"} ${names(o)}`,
              note: [
                clockOf(o)(ridesOf(o)[0]?.from.time ?? o.start),
                track,
                by > 0 ? `${by} min slower` : "as fast",
              ]
                .filter(Boolean)
                .join(", "),
              when: "",
            };
          }),
        })
      : { part: "note", children: "Nothing else goes there now." },
    foot: [
      ask("All ways", `Show all ways for my route ${route.name}.`),
      ...(first
        ? [
            ask(
              `Follow ${inLine(ridesOf(first)[0] as Leg)}`,
              `Follow the ${clockOf(first)(first.start)} journey of my route ${route.name}.`,
              { main: true },
            ),
          ]
        : [OPEN]),
    ],
  };
}

/** The first ride of a journey, as a departure's row takes it. */
function asDeparture(j: Journey): Departure {
  const [l] = ridesOf(j);
  return {
    line: l?.line ?? "",
    mode: l?.mode ?? "",
    headsign: l?.headsign ?? endOf(j),
    time: l?.from.time ?? j.start,
    scheduled: l?.from.time ?? j.start,
    live: l?.live ?? false,
    track: l?.from.track,
    color: l?.color,
    textColor: l?.textColor,
    cancelled: false,
  };
}

/** What the Person keeps, now: a route in trouble first, else what leaves from their stops. */
export function soonCard(boards: StopBoard[], routes: RouteNow[], stops: number, now: Date): DrawnCard {
  for (const r of routes) {
    const trouble = troubleOf(r);
    if (trouble) return troubleCard(r, trouble.title);
  }
  if (!stops) return EMPTY;
  const [route] = routes.filter((r) => r.journey);
  const j = route?.journey;
  return {
    title: "Your stops",
    note: j ? `${route.route.name}: leave ${clockOf(j)(j.start)}, ${ridesIn(j)}` : "What leaves next",
    children: boards.flatMap((b): Piece[] => {
      const lines = linesOf(b.departures, now).slice(0, 2);
      const rows = lines.map((l) => {
        const { after: _, send: __, ...row } = departureRow(l.first, { id: b.stop.id, tz: b.tz }, now);
        return row;
      });
      return [
        { part: "heading", text: shortName(b.stop.name) },
        rows.length ? own("departures", { rows }) : { part: "note", children: "Nothing leaves here soon." },
      ];
    }),
    foot: OPEN,
  };
}
