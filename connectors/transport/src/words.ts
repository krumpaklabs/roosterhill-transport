// The page's and the chat cards' words: times, lengths, prices and stops' names.
import type { Control } from "@roosterhill/connector";
import { type Journey, minutesBetween } from "./journeys/legs";
import { KINDS, kindOf } from "./stations/lines";

/** A time as the stop's own clock shows it (08:12). */
export function clockAt(iso: string, tz?: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      ...(tz ? { timeZone: tz } : {}),
    });
  } catch {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  }
}

/** "now", "3 min", or the clock time once it is an hour away. */
export function inMinutes(iso: string, now: Date, tz?: string) {
  const m = minutesBetween(now.toISOString(), iso);
  if (m === undefined) return "";
  if (m <= 0) return "now";
  return m < 60 ? `${m} min` : clockAt(iso, tz);
}

/** 46 min, or 1 h 13 min. */
export const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** What stops somewhere, in plain words and a set order: "Train, Metro, Tram, Bus". */
export function modesText(modes: string[] | undefined): string | undefined {
  const words = new Set((modes ?? []).map(kindOf));
  const order = KINDS.filter((k) => k !== "Other" && words.has(k));
  return order.length ? order.join(", ") : undefined;
}

/** A stop's town and what stops there, for the line under its name: "Amsterdam · Tram, Bus". */
export const stopDetail = (s: { area?: string | undefined; modes?: string[] | undefined }) =>
  [s.area, modesText(s.modes)].filter(Boolean).join(" · ") || undefined;

/** "Amsterdam, Overtoom" as "Overtoom": OpenOV names a stop with its town first, which the page already shows. */
export const town = (name: string) => /^([^,]{2,40}), /.exec(name)?.[1];
export const shortName = (name: string, of?: string) => {
  const t = town(of ?? name);
  return t && name.startsWith(`${t}, `) ? name.slice(t.length + 2) : name;
};

/** "Beograd Plus - Sekretarijat za javni prevoz ...": the operator's name before its long tail. */
export const operator = (agency: string | undefined) => agency?.split(" - ")[0];

/** €8.70: a price in whole cents, as the Netherlands writes it on a ticket. */
export const euros = (cents: number) => `€${(cents / 100).toFixed(2)}`;

export const transfers = (j: Journey) =>
  j.transfers === 0 ? "No changes" : j.transfers === 1 ? "1 change" : `${j.transfers} changes`;

export const button = (label: string, extra: Partial<Extract<Control, { kind: "button" }>>): Control => ({
  kind: "button",
  label,
  ...extra,
});
