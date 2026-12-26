// The routes kept until 26 December 2026 (two places each), read as destinations. A route deleted before then can still be
// undone for 7 days, so they are looked for each time. DELETE this file after 10 January 2027, with its lines in store.ts.
import type { End } from "./data";
import type { SavedDestination } from "./store";
import { isHere, isSpot } from "./words/written";

type OldRoute = { name: string; from: End; to: End; country?: string };

const upper = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
/** "Home to work" goes to Work. */
export const goal = (route: string) => upper(/\S to (\S.*)$/i.exec(route)?.[1] ?? route);
/** "Home to work" begins at Home; one named otherwise begins at its From, but a bare spot there has no name. */
const start = (route: string, from: End) =>
  /^(\S.*?) to \S/i.exec(route)?.[1]?.replace(/^./, (c) => c.toUpperCase()) ??
  (/^-?\d+(\.\d+)?,/.test(from.name) ? undefined : from.name);

/** Where the routes went and began, each place once: "Home" of "Home to work" comes along. */
export function destinationsOf(routes: OldRoute[], kept: SavedDestination[]): SavedDestination[] {
  const made = (
    all: SavedDestination[],
    ends: { name: string | undefined; to: End; country?: string | undefined }[],
  ) => {
    const so: SavedDestination[] = [];
    for (const { name, to, country } of ends) {
      const mine = all.concat(so).filter((d) => d.country === country);
      if (name === undefined || isHere(to.name) || mine.some((d) => d.to.place === to.place)) continue;
      const taken = (called: string) => mine.some((d) => d.name.toLowerCase() === called.toLowerCase());
      let called = name;
      for (let n = 2; taken(called); n++) called = `${name} ${n}`;
      so.push({ name: called, to, ...(country ? { country } : {}) });
    }
    return so;
  };
  // An address some route began at has a name of its own already, whatever the way back was called.
  const began = (to: End) => isSpot(to.place) && routes.some((r) => r.from.place === to.place);
  const goals = made(
    kept,
    routes.map(({ name, to, country }) => ({ name: began(to) ? to.name : goal(name), to, country })),
  );
  const starts = made(
    [...kept, ...goals],
    routes.map(({ name, from, country }) => ({ name: start(name, from), to: from, country })),
  );
  return [...starts, ...goals];
}
