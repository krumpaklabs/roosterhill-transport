// One departure: where it is now, its stops from the Person's on, the ones after it, its price, and Take this one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import { listed } from "@roosterhill/connector/words";
import { type Journey, type Leg, minutesBetween, spotOf } from "../../journeys/legs";
import type { Departure } from "../../services/transitous";
import { RAIL, rideTitle } from "../../stations/lines";
import { say } from "../../words/words";
import { clockAt, shortName } from "../../words/written";
import { big, does, line, list, markOf, own, sends, sheet, trackOf, until } from "../bits";
import { sketched } from "../map/map-part";

type Vehicle = {
  dep: Departure;
  /** The kept or tapped stop it leaves from. */
  stop: { id: string; name: string };
  tz?: string | undefined;
  /** Its whole run, when it was looked up. */
  trip?: Journey | undefined;
  /** The part of it from the stop on (`rideFrom`). */
  ride?: Journey | undefined;
  /** What it costs to its end, from here. */
  price?: string | undefined;
  /** Clock times of the ones after it. */
  later: string[];
};

const rideOf = (trip: Journey | undefined) => trip?.legs.find((l) => l.mode !== "WALK");
const callsIn = (l: Leg) => [l.from, ...l.stops, l.to];

/** A run from one of its stops to its end, as a journey of its own; nothing when it doesn't call there. */
export function rideFrom(trip: Journey | undefined, stop: string, time: string): Journey | undefined {
  const leg = rideOf(trip);
  if (!leg) return undefined;
  const calls = callsIn(leg);
  const same = (name: string) => name === stop || name.endsWith(`, ${stop}`) || stop.endsWith(`, ${name}`);
  const byName = calls.findIndex((c) => same(c.name));
  const i = byName >= 0 ? byName : calls.findIndex((c) => c.time === time);
  const from = calls[i];
  if (!from || i === calls.length - 1) return undefined;
  const at = i === 0 ? spotOf(leg.from) : leg.stops[i - 1]?.at;
  const minutes = minutesBetween(from.time, leg.to.time) ?? leg.minutes;
  const mine: Leg = {
    ...leg,
    from: { ...from, tz: leg.from.tz, ...(at ?? {}) },
    stops: leg.stops.slice(i),
    minutes,
  };
  return { start: from.time, end: leg.to.time, minutes, transfers: 0, legs: [mine] };
}

/** "Now between Diemen Zuid and Duivendrecht", by the times it has now. */
function whereNow(trip: Journey | undefined, now: Date, tz: string | undefined): string | undefined {
  const leg = rideOf(trip);
  if (!leg) return undefined;
  const calls = callsIn(leg);
  const next = calls.findIndex((c) => Date.parse(c.time) > now.getTime());
  const [before, after] = [calls[next - 1], calls[next]];
  if (next === 0)
    return say("Starts at {stop} at {clock}", {
      stop: shortName(leg.from.name),
      clock: clockAt(leg.from.time, tz),
    });
  if (!before || !after) return undefined;
  return say("Now between {stop} and {next}", { stop: shortName(before.name), next: shortName(after.name) });
}

/** The stops of a ride with their times. */
export const stopTimes = (l: Leg, tz: string | undefined, now?: Date) =>
  callsIn(l).map((c) => ({
    time: clockAt(c.time, tz),
    name: shortName(c.name),
    ...(now && Date.parse(c.time) < now.getTime() ? { past: true } : {}),
  }));

export function departureWindow(id: string, v: Vehicle, now: Date): DrawnWindow {
  const { dep, trip, tz } = v;
  const title = rideTitle(dep.mode, dep.line, shortName(dep.headsign));
  const ride = v.ride?.legs[0];
  const where = whereNow(trip, now, tz);
  const track = trackOf(dep.mode, dep.track);
  const minutes = until(dep.time, now);
  const { value, unit } = big(minutes);
  const tag = dep.cancelled
    ? { text: say("Cancelled"), tone: "bad" as const }
    : dep.delayMin && dep.delayMin > 0
      ? { text: say("{n} min late", { n: dep.delayMin ?? 0 }), tone: "bad" as const }
      : dep.live
        ? { text: say("On time"), tone: "good" as const }
        : undefined;
  const stops = ride
    ? stopTimes(ride, tz)
    : // Without its whole run: the Person's stop and the next few.
      [{ name: dep.stop ?? v.stop.name, time: dep.time }, ...(dep.onward ?? [])].map((c) => ({
        name: shortName(c.name),
        time: clockAt(c.time, tz),
      }));
  const facts: Piece[] = [
    ...(v.later.length
      ? [
          line(say("After this one"), {
            note: `${listed(v.later)}${track ? `, ${track.toLowerCase()}` : ""}`,
            tight: true,
          }),
        ]
      : []),
    ...(v.price && RAIL.test(dep.mode)
      ? [line(say("2nd class to {stop}", { stop: shortName(dep.headsign) }), { value: v.price, tight: true })]
      : []),
  ];
  return sheet(
    id,
    title,
    [
      ...(ride
        ? [own("small-map", sketched([ride], say("The way to {stop}", { stop: shortName(dep.headsign) })))]
        : []),
      ...(where ? [{ part: "note" as const, children: where }] : []),
      own("run", {
        mark: markOf(dep),
        ...(track ? { track } : {}),
        ...(tag ? { tag } : {}),
        ...(minutes < 1 ? { when: say("Now") } : { when: value, ...(unit ? { unit } : {}) }),
      }),
      own("stops", { groups: [{ stops: stops.map((s, i) => ({ ...s, ...(i ? {} : { mine: true }) })) }] }),
      ...(facts.length ? [list(facts)] : []),
    ],
    dep.tripId && ride && !dep.cancelled
      ? {
          foot: sends(
            say("Take this one"),
            does("take", {
              trip: dep.tripId,
              stop: v.stop.id,
              name: dep.stop ?? v.stop.name,
              time: dep.time,
            }),
            { kind: "main" },
          ),
        }
      : {},
  );
}
