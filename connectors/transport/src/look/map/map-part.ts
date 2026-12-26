// The map of the pages: to plan on, with the ways there, with one journey, and with the one being followed.
import type { MapSpot, Piece, Send } from "@roosterhill/connector";
import type { Followed } from "@roosterhill/connector/own/transport";
import type { Draft } from "../../data";
import { type Journey, type Leg, spotOf } from "../../journeys/legs";
import { lineColour } from "../../stations/lines";
import { metres } from "../../stations/same-station";
import { say } from "../../words/words";
import { does, isWalk, own, placeIcon, whereOf, zone } from "../bits";
import { freshOf, type Kept } from "../read";
import { fromHere, setsOut } from "../saved/destinations-area";
import { callsOf, viewOf, waysOf } from "./on-map";

/** "Now", or the time picked: "Leave 08:40". */
const whenSays = ({ when, time }: Draft) => {
  if (when === "0" || !time) return say("Now");
  return when === "leave" ? say("Leave {time}", { time }) : say("Arrive {clock}", { clock: time });
};

/** From, To, the destinations, when, and Go, over the map. */
function panel(k: Kept) {
  const { open } = k;
  const { when, time, from, to } = open;
  const choice: Piece = {
    part: "choice",
    label: say("When"),
    name: "when",
    options: [
      { value: "0", label: say("Now") },
      { value: "leave", label: when === "leave" && time ? whenSays(open) : say("Leave at") },
      { value: "arrive", label: when === "arrive" && time ? whenSays(open) : say("Arrive by") },
    ],
    on: when,
    send: does("pick-when"),
  };
  return {
    here: !from,
    swap: does("swap") as Send,
    quick: k.destinations
      .filter((d) => d.to.place !== from?.place)
      .map((d) => {
        const at = whereOf(d.to);
        return {
          label: d.name,
          icon: placeIcon(d.name),
          ...(at ? { at } : {}),
          send: setsOut(k, "go", d.name),
        };
      }),
    children: choice,
    when: whenSays(open),
    go: does("go", to ? fromHere(k) : {}),
  };
}

export function mapPart(
  k: Kept,
  size: "plan" | "ways" | "journey" | "home",
  {
    journey,
    follow,
    at,
    now,
  }: { journey?: Journey | undefined; follow?: Followed; at?: MapSpot | undefined; now?: Date } = {},
): Piece {
  const legs = journey?.legs ?? [];
  // On the page itself what was chosen goes after an hour.
  const { from, to } = now ? freshOf(k.draft, now) : k.draft;
  const [start, end] = [spotOf(legs[0]?.from), spotOf(legs.at(-1)?.to)];
  const asEnd = (e: typeof from, spot: MapSpot | undefined) => ({
    ...(e ? { value: e.name, id: e.place } : {}),
    ...(spot ? { at: spot } : {}),
  });
  const tz = journey && zone(journey);
  const alone = size === "journey" || size === "home";
  // A journey opens on the walk it starts with, where one is now; the rest is a move of the map away.
  const walk = alone && !follow && isWalk(legs[0]) ? [start, spotOf(legs[0]?.to)] : [];
  const ahead = legs[1]?.stops[0]?.at;
  const [, first] = walk;
  // With the way on from there, where the next stop is near.
  const open = [...walk, first && ahead && metres(first, ahead) < 2000 ? ahead : undefined].filter(
    (x) => x !== undefined,
  );
  return own("map", {
    title: follow ? follow.title : size === "plan" ? say("Plan a journey") : say("The journey on the map"),
    size,
    view: viewOf(k.country, at ?? k.stops[0]),
    ...(tz ? { tz } : {}),
    // One journey is where it goes, whatever From and To have become since.
    from: asEnd(from, alone || follow ? start : (whereOf(from) ?? start)),
    to: asEnd(to, alone || follow ? end : (whereOf(to) ?? end)),
    ways: waysOf(legs),
    calls: callsOf(legs),
    ...(open.length ? { open } : {}),
    ...(follow ? { follow } : size === "plan" ? { station: "station", panel: panel(k) } : {}),
    ...(size === "ways" ? { station: "station" } : {}),
  });
}

/** A line's points, written as one text (Google's polyline code, at six decimals). */
function points(shape: string): MapSpot[] {
  const out: MapSpot[] = [];
  let [i, lat, lon] = [0, 0, 0];
  const next = () => {
    let [value, step, byte] = [0, 1, 0];
    do {
      byte = shape.charCodeAt(i++) - 63;
      value += (byte & 31) * step;
      step *= 32;
    } while (byte >= 32 && i < shape.length);
    return value % 2 ? -(value + 1) / 2 : value / 2;
  };
  while (i < shape.length) {
    lat += next();
    lon += next();
    out.push({ lat: lat / 1e6, lon: lon / 1e6 });
  }
  return out;
}

/** The part of a vehicle's way that one rides. */
function between(way: MapSpot[], from: MapSpot | undefined, to: MapSpot | undefined) {
  const nearest = (spot: MapSpot | undefined, none: number) => {
    if (!spot) return none;
    const far = way.map((p) => metres(p, spot));
    return far.indexOf(Math.min(...far));
  };
  const [a, b] = [nearest(from, 0), nearest(to, way.length - 1)];
  return a < b ? way.slice(a, b + 1) : way;
}

/** So many points at most: enough for a small picture. */
const FINE = 160;

/** Legs as lines for a small map or a sketch: along their way, else from stop to stop. */
export function sketched(legs: Leg[], label: string) {
  return {
    label,
    ways: legs.flatMap((l) => {
      const calls = [spotOf(l.from), ...l.stops.map((x) => x.at), spotOf(l.to)].filter(
        (x) => x !== undefined,
      );
      const all = l.shape ? between(points(l.shape), calls[0], calls.at(-1)) : calls;
      const each = Math.ceil(all.length / FINE);
      const some = all.filter((_, i) => i % each === 0 || i === all.length - 1);
      if (some.length < 2) return [];
      return [
        {
          points: some,
          ...(l.mode === "WALK" ? {} : { line: lineColour(l.mode, l.color, l.textColor, l.line) }),
        },
      ];
    }),
    calls: callsOf(legs),
  };
}
