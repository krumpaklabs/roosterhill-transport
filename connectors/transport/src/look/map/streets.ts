// The map in a chat card. A card can load nothing, so its streets are read here, from OpenFreeMap, and go along as lines:
// where the journey starts, with the walk to the first stop and the stations around it.
import type { MapSpot } from "@roosterhill/connector";
import type { Fetch } from "@roosterhill/connector/outside";
import type { TransportOwn } from "@roosterhill/connector/own/transport";
import type { Leg } from "../../journeys/legs";
import { stationsIn } from "../../page/map";
import type { Transitous } from "../../services/transitous";
import { sketched } from "./map-part";
import { type Shape, shapesIn } from "./tiles";

type Sketch = TransportOwn["sketch"];
type Frame = NonNullable<Sketch["frame"]>;
type Point = [x: number, y: number];

export const TILES = "tiles.openfreemap.org";
/** The size of the drawing, in its own units. */
const [WIDE, HIGH] = [600, 270];
/** Metres from side to side, at least; how much larger than the walk; and the room for a pin above it, for names under it. */
const [LEAST, ROOM, LOWER] = [1800, 2.4, 0.04];
const MOST = 6000;
/** What a card may hold of streets, in letters: without the smallest streets, else without any. */
const LETTERS = 40_000;
const MAX_ZOOM = 14;

/** Where a place is on the world's square map, from 0 to 1. */
const world = ({ lat, lon }: MapSpot): Point => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
const spotAt = ([x, y]: Point): MapSpot => ({
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  lon: x * 360 - 180,
});

/** The part of the world shown: the walk that comes first, else the first stop. */
function frameOf(ways: Sketch["ways"]): { min: Point; size: number } | null {
  const [first] = ways;
  const start = first?.points[0];
  if (!first || !start) return null;
  const seen = (first.line ? [start] : first.points).map(world);
  const [xs, ys] = [seen.map((p) => p[0]), seen.map((p) => p[1])];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const metre = 1 / (40_075_017 * Math.cos((start.lat * Math.PI) / 180));
  const needs = Math.max(right - left, (bottom - top) * (WIDE / HIGH)) * ROOM;
  const size = Math.min(MOST * metre, Math.max(LEAST * metre, needs));
  return {
    min: [(left + right - size) / 2, (top + bottom) / 2 - (size * HIGH * (0.5 - LOWER)) / WIDE],
    size,
  };
}

const EDGE = 12;
const inside = ([x, y]: Point) => x > -EDGE && x < WIDE + EDGE && y > -EDGE && y < HIGH + EDGE;

/** An area without what lies over a side of the drawing: each side cuts it in turn. */
function cut(area: Point[]): Point[] {
  const sides: [axis: 0 | 1, at: number, sign: 1 | -1][] = [
    [0, -EDGE, 1],
    [0, WIDE + EDGE, -1],
    [1, -EDGE, 1],
    [1, HIGH + EDGE, -1],
  ];
  return sides.reduce<Point[]>((all, [axis, at, sign]) => {
    const isIn = (p: Point) => (p[axis] - at) * sign >= 0;
    return all.flatMap((p, i) => {
      const before = all.at(i - 1) ?? p;
      if (isIn(p) === isIn(before)) return isIn(p) ? [p] : [];
      const t = (at - before[axis]) / (p[axis] - before[axis]);
      const on: Point = [before[0] + t * (p[0] - before[0]), before[1] + t * (p[1] - before[1])];
      return isIn(p) ? [on, p] : [on];
    });
  }, area);
}

/** A line's pieces that are in sight, each with the point before and after it. */
function pieces(line: Point[]): Point[][] {
  const all: Point[][] = [];
  let open: Point[] | null = null;
  line.forEach((p, i) => {
    const before = line[i - 1];
    if (inside(p)) {
      if (!open) {
        open = before ? [before] : [];
        all.push(open);
      }
      open.push(p);
    } else if (open) {
      open.push(p);
      open = null;
    }
  });
  return all;
}

/** Points as an SVG path of whole numbers, each from the one before; those on top of each other once. */
function path(points: Point[], close: boolean) {
  let [x, y] = [0, 0];
  let said = "";
  for (const p of points) {
    const [a, b] = [Math.round(p[0]), Math.round(p[1])];
    if (!said) said = `M${a} ${b}l`;
    else if (Math.abs(a - x) + Math.abs(b - y) < 2) continue;
    else said += `${a - x} ${b - y} `;
    [x, y] = [a, b];
  }
  return said.endsWith("l") ? "" : said.trimEnd() + (close ? "z" : "");
}

const BIG = new Set(["motorway", "trunk", "primary", "secondary"]);
const SMALL = new Set(["tertiary", "minor"]);
const RAILS = new Set(["rail", "transit"]);

type Lines = Pick<Frame, "water" | "roads" | "streets" | "rails">;

/** Water, roads and railways in a part of the world. */
async function linesIn(fetcher: Fetch, { min, size }: { min: Point; size: number }): Promise<Lines> {
  const read = async (url: string) => {
    const answer = await fetcher(url);
    if (!answer.ok) throw new Error(`${TILES} answered ${answer.status}`);
    return answer;
  };
  const about: { tiles?: string[] } = await (await read(`https://${TILES}/planet`)).json();
  const address = about.tiles?.[0] ?? "";
  const zoom = Math.min(MAX_ZOOM, Math.floor(Math.log2(1 / size)));
  const side = 2 ** zoom;
  const k = WIDE / size;
  const [left, top] = min.map((v) => Math.floor(v * side)) as Point;
  const right = Math.floor((min[0] + size) * side);
  const bottom = Math.floor((min[1] + (size * HIGH) / WIDE) * side);
  const wanted: Point[] = [];
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) wanted.push([x, y]);
  const tiles = await Promise.all(
    wanted.map(async ([x, y]) => {
      const url = address.replace("{z}", `${zoom}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
      const tile = new Uint8Array(await (await read(url)).arrayBuffer());
      const place = ([a, b]: Point): Point => [((x + a) / side - min[0]) * k, ((y + b) / side - min[1]) * k];
      const layers = shapesIn(tile, ["water", "transportation"]);
      const placed = (all: Shape[] = []) =>
        all.map((s) => ({ ...s, parts: s.parts.map((p) => p.map(place)) }));
      return { water: placed(layers.water), ways: placed(layers.transportation) };
    }),
  );
  const ways = tiles.flatMap((t) => t.ways).filter((s) => s.kind === "line");
  const of = (kinds: Set<string>) =>
    ways
      .filter((s) => kinds.has(s.class))
      .flatMap((s) => s.parts.flatMap(pieces))
      .map((p) => path(p, false))
      .join("");
  const water = tiles
    .flatMap((t) => t.water)
    .filter((s) => s.kind === "area")
    .flatMap((s) => s.parts.map((p) => path(cut(p), true)))
    .join("");
  return { water, roads: of(BIG), streets: of(SMALL), rails: of(RAILS) };
}

const lettersOf = (l: Lines) => l.water.length + l.roads.length + l.streets.length + l.rails.length;

/** The journey's way for a chat card: over streets where they can be read, else the way alone. */
export async function cardMap(
  legs: Leg[],
  planner: Pick<Transitous, "stationsIn">,
  fetcher?: Fetch,
): Promise<Omit<Sketch, "label">> {
  const { label: _none, ...plain } = sketched(legs, "");
  const part = frameOf(plain.ways);
  if (!fetcher || !part) return plain;
  const [low, high] = [
    spotAt([part.min[0], part.min[1] + (part.size * HIGH) / WIDE]),
    spotAt([part.min[0] + part.size, part.min[1]]),
  ];
  try {
    const [lines, stations] = await Promise.all([
      linesIn(fetcher, part),
      stationsIn(planner, low, high, 13).catch(() => []),
    ]);
    const light = lettersOf(lines) > LETTERS ? { ...lines, streets: "" } : lines;
    if (lettersOf(light) > LETTERS) return plain;
    const near = stations.map((s) => ({ name: s.label, at: { lat: s.lat, lon: s.lon } }));
    return { ...plain, frame: { low, high, wide: WIDE, tall: HIGH, ...light, near } };
  } catch (e) {
    console.warn(`A chat card's map without streets: ${e instanceof Error ? e.message : "no answer"}`);
    return plain;
  }
}
