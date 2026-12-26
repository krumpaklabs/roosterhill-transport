// What From and To answer with as the Person types, and the stops around a spot.
import type { Suggestion } from "@roosterhill/connector";
import { suggestStops } from "../../load";
import type { Transitous } from "../../services/transitous";
import { metres } from "../../stations/same-station";
import { modesText, shortName } from "../../words/written";
import { PAGE, spotIn } from "../bits";
import type { Store } from "../read";

const MOST = 8;
/** Places are only for what is no stop: so many keep room when there are stops too. */
const PLACES = 3;

/** Picks a place: the page's script (packages/ui/own/transport) sends it with the window's form. */
const picks = (place: string, at: { lat: number; lon: number }) =>
  `${PAGE}?place=${encodeURIComponent(place)}&at=${encodeURIComponent(`${at.lat},${at.lon}`)}`;
/** As long as the Hub lets an address be. */
const fits = (s: Suggestion) => (s.href?.split("?")[1]?.length ?? 0) <= 200;

/** The Person's own stops that match, the country's, and then addresses and other places. */
export async function suggestPlaces(store: Store, planner: Transitous, q: string): Promise<Suggestion[]> {
  const text = q.trim();
  if (text.length < 2) return [];
  const [stops, country, kept] = await Promise.all([
    suggestStops(store, planner, q),
    store.country(),
    store.stops(),
  ]);
  const near = kept.find((s) => !country || s.country === country);
  const places = await planner.places(text, { country: country ?? undefined, near }).catch(() => []);
  const found = places.slice(0, PLACES).map((p): Suggestion => {
    // Five decimals are a metre, and a short address.
    const at = { lat: Number(p.at.lat.toFixed(5)), lon: Number(p.at.lon.toFixed(5)) };
    const place = `${at.lat},${at.lon}`;
    return {
      value: place,
      label: p.name,
      ...(p.area && p.area !== p.name ? { detail: p.area } : {}),
      icon: "map-pin",
      at,
      href: picks(place, at),
    };
  });
  const own = stops.flatMap((s): Suggestion[] =>
    s.at
      ? [
          {
            ...s,
            ...(s.detail ? { detail: s.detail.replace(" · ", ", ") } : {}),
            icon: "bus",
            href: picks(s.value, s.at),
          },
        ]
      : [],
  );
  return [...own.slice(0, MOST - found.length), ...found].filter(fits);
}

/** About a kilometre around, in degrees. */
const [HIGH, WIDE] = [0.012, 0.02];
const CLOSE_BY = 16;

/** The stops around "lat,lon", which the browser rounds to about 500 metres. Nothing of it is kept. */
export async function suggestNear(planner: Transitous, q: string): Promise<Suggestion[]> {
  const spot = spotIn(q.trim());
  if (!spot || Math.abs(spot.lat) > 85 || Math.abs(spot.lon) > 180) return [];
  // To the grid again, so nothing finer is ever asked for or cached.
  const at = { lat: Math.round(spot.lat * 200) / 200, lon: Math.round(spot.lon * 200) / 200 };
  const [min, max] = [
    { lat: at.lat - HIGH, lon: at.lon - WIDE },
    { lat: at.lat + HIGH, lon: at.lon + WIDE },
  ];
  const found = await planner.stationsIn(min, max, CLOSE_BY).catch(() => []);
  return found
    .sort((a, b) => metres(a.at, at) - metres(b.at, at))
    .slice(0, MOST)
    .map((s) => {
      const detail = modesText(s.modes);
      return { value: s.id, label: shortName(s.name), ...(detail ? { detail } : {}), at: s.at };
    });
}
