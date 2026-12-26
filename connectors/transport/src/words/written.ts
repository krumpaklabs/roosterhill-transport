// The page's and the chat cards' words: times, lengths, prices and stops' names.

import { inEuros } from "@roosterhill/connector/euros";
import { LANGUAGES, numeral, speaking } from "@roosterhill/connector/words";
import { KINDS, kindOf, kindSaid } from "../stations/lines";
import { say } from "./words";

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

/** Where the map says the Person is. */
export const here = () => say("Where I am");
/** Whether that is what a place is called: a journey keeps it in the language it was picked in. */
export const isHere = (name: string) => LANGUAGES.some((one) => name === speaking(one, here));
/** Whether a place is a spot on the map ("52.36,4.87"), not a stop. */
export const isSpot = (place: string) => /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(place);

/** Where such a spot is. */
export const spotIn = (place: string) => {
  const [lat, lon] = place.split(",").map(Number);
  return isSpot(place) && lat !== undefined && lon !== undefined ? { lat, lon } : undefined;
};

/** A destination as From or To: a stop has its own name, an address is called what the Person calls it. */
export const endAt = <P extends { name: string; place: string }>({ name, to }: { name: string; to: P }): P =>
  isSpot(to.place) ? { ...to, name } : to;

/** What stops somewhere, in plain words and a set order: "Train, Metro, Tram, Bus". */
export function modesText(modes: string[] | undefined): string | undefined {
  const words = new Set((modes ?? []).map(kindOf));
  const order = KINDS.filter((k) => k !== "Other" && words.has(k));
  return order.length ? order.map(kindSaid).join(", ") : undefined;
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

/** €8.70: a price in whole cents, as the Netherlands writes it on a ticket. */
export const euros = (cents: number) =>
  inEuros(numeral(cents / 100, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }));
