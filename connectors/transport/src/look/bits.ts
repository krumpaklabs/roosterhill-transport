// What every new Transport page is made of: its buttons and rows, and how times, lines and places read there.
import type { DrawnWindow, Inside, Piece, Send } from "@roosterhill/connector";
import type { LineBadge, TransportOwn } from "@roosterhill/connector/own/transport";
import type { End } from "../data";
import { type Journey, type Leg, minutesBetween } from "../journeys/legs";
import { badge, lineColour, RAIL, rideTitle } from "../stations/lines";
import { clockAt, euros, shortName } from "../words";

export const PAGE = "/c/transport";
export const WAYS = `${PAGE}/ways`;
/** Where the map says the Person is. */
export const HERE = "Where I am";

type Fields = Record<string, string>;
export const does = (action: string, fields?: Fields): Send => ({ action, ...(fields ? { fields } : {}) });
type Look = { kind?: "main" | "delete"; icon?: string; wide?: boolean; opens?: boolean };
export const goes = (label: string, href: string, look: Look = {}): Piece => ({
  part: "button",
  label,
  href,
  ...look,
});
export const sends = (label: string, send: Send, look: Look = {}): Piece => ({
  part: "button",
  label,
  send,
  ...look,
});
export const saves = (label: string): Piece => ({ part: "button", label, kind: "main", submit: true });
export const DONE = goes("Done", "#close", { kind: "main" });
export const closes = (label = "Cancel") => goes(label, "#close");
export const area = (title: string | undefined, children: Inside, aside?: Inside): Piece => ({
  part: "area",
  ...(title ? { title } : {}),
  ...(aside ? { aside } : {}),
  children,
});
export const list = (children: Inside): Piece => ({ part: "rows", children });
export const line = (
  title: string,
  more: Omit<Extract<Piece, { part: "row" }>, "part" | "title"> = {},
): Piece => ({ part: "row", title, ...more });
export const own = <K extends keyof TransportOwn>(name: K, data: TransportOwn[K]) =>
  ({ part: "own", name, data }) as unknown as Piece;
export const sheet = (
  id: string,
  title: string,
  children: Inside,
  more: Partial<DrawnWindow> = {},
): DrawnWindow => ({
  id,
  title,
  children,
  ...more,
});
/** Back to the window More, for what is behind it. */
export const FROM_MORE = { back: { href: "#more", label: "Back to More" } };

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
  track && `${RAIL.test(mode) ? "Track" : "Platform"} ${track}`;
export const nameOf = (l: Leg) => rideTitle(l.mode, l.line, undefined);
/** "Sprinter to Utrecht Centraal": where the vehicle goes, else where one gets off. */
export const titleOf = (l: Leg) => rideTitle(l.mode, l.line, shortName(l.headsign || l.to.name));
export const changes = (j: Journey) =>
  j.transfers === 0 ? "Direct" : j.transfers === 1 ? "1 change" : `${j.transfers} changes`;
export const stopsOn = (l: Leg) => (l.stops.length ? `${l.stops.length + 1} stops` : "1 stop");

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
