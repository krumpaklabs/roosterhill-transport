// A transit line as the page and the chat cards show it: its colours, its badge and its ride's title.
import type { LineColour } from "@roosterhill/connector";
import { say } from "../words/words";

export const RAIL = /RAIL|LONG_DISTANCE|SUBURBAN|TRAIN/;

/**
 * Calm colours for lines whose operator sends none (GVB's open data has none), so each line on a stop's sign still
 * looks its own: the same line always gets the same one.
 */
const LINE_COLOURS = ["#b5523a", "#2d5b9a", "#2f7a6c", "#6a4f93", "#b58a3c", "#9c4a6c", "#5f6b2d", "#4a5f80"];

/**
 * A line's own colours; else one of LINE_COLOURS picked by its number (so lines 1 to 8 at one stop never share one)
 * or by a hash of its name, or the mode's when it has no name.
 */
export function lineColour(mode: string, color?: string, textColor?: string, line?: string): LineColour {
  if (color) return { color, ink: textColor ?? (dark(color) ? "#ffffff" : "#111111") };
  if (RAIL.test(mode)) return { color: "#ffc917", ink: "#003082" };
  if (line) {
    let h = /^\d+$/.test(line) ? Number(line) : 0;
    if (!h) for (const c of `${mode}|${line}`) h = (Math.imul(h, 31) + (c.codePointAt(0) ?? 0)) >>> 0;
    return { color: LINE_COLOURS[h % LINE_COLOURS.length] as string, ink: "#ffffff" };
  }
  if (mode === "TRAM") return { color: "#2f6fd6", ink: "#ffffff" };
  if (mode === "SUBWAY" || mode === "METRO") return { color: "#1f8a4c", ink: "#ffffff" };
  if (mode === "BUS") return { color: "#7a3fa0", ink: "#ffffff" };
  if (mode === "FERRY") return { color: "#0e7490", ink: "#ffffff" };
  return { color: "#555555", ink: "#ffffff" };
}

function dark(hex: string) {
  const v = Number.parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255);
  return lum < 150;
}

const MODE_WORD: Record<string, string> = {
  TRAM: "Tram",
  BUS: "Bus",
  SUBWAY: "Metro",
  METRO: "Metro",
  FERRY: "Ferry",
  TROLLEYBUS: "Trolleybus",
  COACH: "Coach",
};

/** The kinds of transport a station's tabs and a stop's line name, in the order they show; `kindSaid` says one. */
export const KINDS = ["Train", "Metro", "Tram", "Trolleybus", "Bus", "Coach", "Ferry", "Other"];
export const kindOf = (mode: string) => (RAIL.test(mode) ? "Train" : (MODE_WORD[mode] ?? "Other"));

const SAID: Record<string, () => string> = {
  Train: () => say("Train"),
  Metro: () => say("Metro"),
  Tram: () => say("Tram"),
  Trolleybus: () => say("Trolleybus"),
  Bus: () => say("Bus"),
  Coach: () => say("Coach"),
  Ferry: () => say("Ferry"),
  Other: () => say("Other"),
};
/** A kind of transport as the Person reads it. */
export const kindSaid = (kind: string) => SAID[kind]?.() ?? kind;

/** NS's own words for its trains: the feed writes a series ("IC31", "S44"), which no sign at a station shows. */
export function trainLine(agency: string | undefined, line: string | undefined) {
  if (!line || !agency || !/^NS\b/.test(agency)) return line;
  if (/^ICD?\s?\d*$/.test(line)) return "Intercity";
  if (/^S\s?\d+$/.test(line)) return "Sprinter";
  return /^ECD\b/.test(line) ? "Eurocity Direct" : line;
}

/** "Tram 2 to Centraal", or "Intercity to Utrecht Centraal" for a train whose line is its kind. */
export function rideTitle(mode: string, line: string | undefined, headsign: string | undefined) {
  const word = MODE_WORD[mode];
  const name = word
    ? `${kindSaid(word)} ${line ?? ""}`.trim()
    : (line ?? (RAIL.test(mode) ? say("Train") : say("Ride")));
  return headsign ? say("{name} to {headsign}", { name, headsign }) : name;
}

/** The line's short name for its badge: "2", "IC", "52". */
const BADGE: Record<string, string> = {
  intercity: "IC",
  sprinter: "SPR",
  stoptrein: "ST",
  sneltrein: "SNT",
  eurocity: "EC",
};
export const badge = (line: string | undefined) => {
  const word = (line ?? "").split(" ")[0] ?? "";
  return BADGE[word.toLowerCase()] ?? (word.slice(0, 5) || "•");
};
