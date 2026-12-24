// The stations on the page's map: one dot per station, however many stops it is in the feeds, and only as many as the
// map has room for at a zoom. Trains and metro come first, then trams, then buses.
import { n, type Raw, type Spot, s, spot } from "../journeys/legs";
import { KINDS, kindOf } from "./lines";
import { metres, ownStops } from "./same-station";

/** A station on the map: the stop to plan from, its name, where it is, and what stops there. */
export type MapStation = { id: string; name: string; at: Spot; modes: string[] };

/** How far apart the stops of one station can be. */
const APART_METRES = 250;

/** The least zoom that shows stations at all: further out they would cover the map. */
export const LEAST_ZOOM = 11;

/** From here on every stop shows. */
export const CLOSE = 15;

/** How many stations fit besides those with trains or metro, which always show. */
const room = (zoom: number) => (zoom < 12 ? 0 : zoom < 13 ? 40 : zoom < 14 ? 120 : zoom < CLOSE ? 400 : MOST);

/** The most stations in one answer, so a wide map of a big city stays light. */
const MOST = 600;

/** The place in KINDS of the first kind that stops here: 0 for trains, 1 for metro. */
const rank = (modes: string[]) => Math.min(...modes.map((m) => KINDS.indexOf(kindOf(m))));

/** Transitous' stops as stations, the most used first; `goes` says whether one can travel from a stop. */
export function stationsOf(raw: Raw[], zoom: number, goes: (modes: string[]) => boolean): MapStation[] {
  const stops = raw
    .flatMap((r) => {
      // A platform belongs to its station, which is what one plans from.
      const id = s(r.parentId) ?? s(r.stopId);
      const name = s(r.name);
      const at = spot(r);
      const modes = Array.isArray(r.modes) ? r.modes.filter((m): m is string => typeof m === "string") : [];
      if (!id || !name || !at || modes.length === 0 || !goes(modes)) return [];
      return [{ id, name, at, modes, used: n(r.importance) ?? 0 }];
    })
    .sort((a, b) => rank(a.modes) - rank(b.modes) || b.used - a.used);
  const stations: MapStation[] = [];
  for (const { id, name, at, modes } of stops) {
    const mine = stations.find(
      (x) => metres(x.at, at) < APART_METRES && (x.name === name || ownStops(x.name, [name])(name)),
    );
    if (!mine) stations.push({ id, name, at, modes: [...modes] });
    else for (const m of modes) if (!mine.modes.includes(m)) mine.modes.push(m);
  }
  const rails = stations.filter((x) => rank(x.modes) <= 1);
  const others = stations.filter((x) => rank(x.modes) > 1);
  return [...rails, ...others.slice(0, room(zoom))].slice(0, MOST);
}
