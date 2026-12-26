// What every new Transport page is made of: its buttons and rows, and how times, lines and places read there.
import type { Piece } from "@roosterhill/connector";
import type { LineBadge, TransportOwn } from "@roosterhill/connector/own/transport";
import { goes } from "@roosterhill/connector/pieces";
import { LANGUAGES, speaking } from "@roosterhill/connector/words";
import type { End } from "../data";
import { type Journey, type Leg, minutesBetween } from "../journeys/legs";
import { badge, lineColour, RAIL, rideTitle } from "../stations/lines";
import { many, say } from "../words/words";
import { clockAt, euros, shortName } from "../words/written";

export { area, does, done, goes, line, list, saves, sends, sheet } from "@roosterhill/connector/pieces";

export const PAGE = "/c/transport";
export const WAYS = `${PAGE}/ways`;
/** Where the map says the Person is. */
export const here = () => say("Where I am");
/** Whether that is what a place is called: a journey keeps it in the language it was picked in. */
export const isHere = (name: string) => LANGUAGES.some((one) => name === speaking(one, here));

export const closes = (label = say("Cancel")) => goes(label, "#close");
export const own = <K extends keyof TransportOwn>(name: K, data: TransportOwn[K]) =>
  ({ part: "own", name, data }) as unknown as Piece;
/** Back to the window More, for what is behind it. */
export const FROM_MORE = {
  back: {
    href: "#more",
    get label() {
      return say("Back to More");
    },
  },
};

/** 34 min, or 2 h 10. */
export const long = (m: number) => {
  const [h, left] = [Math.floor(m / 60), m % 60];
  return h ? `${h} h${left ? ` ${String(left).padStart(2, "0")}` : ""}` : `${m} min`;
};
/** The same as a big number with its unit. */
export const big = (m: number) =>
  m < 60 ? { value: String(Math.max(0, m)), unit: "min" } : { value: long(m) };
export const until = (iso: string, now: Date) => minutesBetween(now.toISOString(), iso) ?? 0;

export const isWalk = (l: Leg | undefined) => l?.mode === "WALK";
export const ridesOf = (j: Journey) => j.legs.filter((l) => !isWalk(l));
/** The day of a moment on that clock (2026-12-25), as a date field takes it. */
export const dayIn = (at: Date, tz: string | undefined) =>
  at.toLocaleDateString("en-CA", tz ? { timeZone: tz } : {});
export const zone = (j: Journey) => ridesOf(j)[0]?.from.tz ?? j.legs[0]?.from.tz;
export const clockOf = (j: Journey) => (iso: string) => clockAt(iso, zone(j));
export const markOf = (l: Pick<Leg, "mode" | "color" | "textColor" | "line">): LineBadge => ({
  label: badge(l.line),
  line: lineColour(l.mode, l.color, l.textColor, l.line),
});
/** "Track 4" for a train, "Platform B" for the rest. */
export const trackOf = (mode: string, track: string | undefined) =>
  track && (RAIL.test(mode) ? say("Track {track}", { track }) : say("Platform {track}", { track }));
export const nameOf = (l: Leg) => rideTitle(l.mode, l.line, undefined);
/** "Sprinter to Utrecht Centraal": where the vehicle goes, else where one gets off. */
export const titleOf = (l: Leg) => rideTitle(l.mode, l.line, shortName(l.headsign || l.to.name));
export const changes = (j: Journey) =>
  j.transfers === 0 ? say("Direct") : many(j.transfers, "{n} change", "{n} changes");
export const stopsOn = (l: Leg) => many(l.stops.length + 1, "{n} stop", "{n} stops");

/** What the priced trains of a journey cost together. */
export function fare(j: Journey) {
  const priced = j.legs.flatMap((l) => (l.fare ? [l.fare.cents] : []));
  return priced.length ? euros(priced.reduce((a, b) => a + b, 0)) : undefined;
}
export const isLate = (l: Leg) => Boolean(l.live && l.delayMin && l.delayMin > 0);

const KIND_ICONS: [RegExp, string][] = [
  [/WALK/, "walk"],
  [RAIL, "train"],
  [/SUBWAY|METRO/, "metro"],
  [/TRAM/, "tram"],
  [/FERRY/, "ship"],
];
export const iconOf = (mode: string) => KIND_ICONS.find(([is]) => is.test(mode))?.[1] ?? "bus";

/** An icon for a kept route, by the usual names for one. */
export function routeIcon(name: string) {
  const n = name.toLowerCase();
  if (/gym|sport|fitness/.test(n)) return "activity";
  if (/home|parents|family/.test(n)) return "house";
  return /work|office|school|uni/.test(n) ? "shopping-bag" : "route";
}

/** The page's other places: how the planner is asked for one is its stop id, or where it is. */
export const isSpot = (place: string) => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(place);
export const spotIn = (place: string) => {
  const [lat, lon] = place.split(",").map(Number);
  return isSpot(place) && lat !== undefined && lon !== undefined ? { lat, lon } : undefined;
};
export const whereOf = (e: End | undefined) => e?.at ?? (e ? spotIn(e.place) : undefined);
