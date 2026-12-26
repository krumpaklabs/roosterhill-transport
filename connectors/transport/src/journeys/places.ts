// A place an Agent or an older form names, as the planner is asked for it.
import { ArgError } from "@roosterhill/connector/args";
import { COUNTRIES } from "../countries";
import type { End } from "../data";
import type { Transitous } from "../services/transitous";
import type { SavedStop } from "../store";

const LATLON = /^-?\d{1,2}(\.\d+)?,\s*-?\d{1,3}(\.\d+)?$/;

/** A place as Transitous takes it: a 'lat,lon' pair or a stop id, with a name to show. */
export async function resolvePlace(
  planner: Transitous,
  value: string,
  country: string | undefined,
  kept: SavedStop[],
): Promise<End> {
  if (LATLON.test(value)) return { name: value, place: value.replace(/\s/g, "") };
  const known = kept.find((s) => s.id === value || s.name.toLowerCase() === value.toLowerCase());
  if (known) return { name: known.name, place: known.id, at: { lat: known.lat, lon: known.lon } };
  // A stop id has no spaces and an underscore or colon in it (nl-OpenOV_stoparea:123); anything else is a name.
  if (!/\s/.test(value) && /[_:]/.test(value)) return { name: value, place: value };
  const [best] = await planner.stops(value, { country });
  if (!best)
    throw new ArgError(`No stop called "${value}" found${country ? ` in ${COUNTRIES[country]}` : ""}.`);
  return { name: best.name, place: best.id, at: { lat: best.lat, lon: best.lon } };
}
