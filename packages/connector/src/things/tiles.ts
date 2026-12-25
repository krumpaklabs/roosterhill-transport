// OpenFreeMap's map tiles (https://openfreemap.org: OpenStreetMap's data, no key, no limit): which ones hold a part of the
// world, and what is in one (Mapbox Vector Tiles, a protobuf): lines and areas for a small map, points with what they are.
import type { Fetch } from "../outside";
import type { MapSpot } from "../places";

export const TILES = "tiles.openfreemap.org";
/** The closest there is, which has every shop. */
export const MAX_ZOOM = 14;

export type Point = [x: number, y: number];

/** Where a place is on the world's square map, from 0 to 1. */
export const world = ({ lat, lon }: MapSpot): Point => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)];
};
export const spotAt = ([x, y]: Point): MapSpot => ({
  lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI,
  lon: x * 360 - 180,
});
/** A metre on that map, at this height of the world. */
export const metreAt = (lat: number) => 1 / (40_075_017 * Math.cos((lat * Math.PI) / 180));

/** Reads every tile of a part of the world, and gives each to `use` with how a point in it lies on the world's map. */
export async function eachTile<T>(
  fetcher: Fetch,
  { min, max, zoom }: { min: Point; max: Point; zoom: number },
  use: (tile: Uint8Array, place: (p: Point) => Point) => T,
): Promise<T[]> {
  const read = async (url: string) => {
    const answer = await fetcher(url);
    if (!answer.ok) throw new Error(`${TILES} answered ${answer.status}`);
    return answer;
  };
  const about: { tiles?: string[] } = await (await read(`https://${TILES}/planet`)).json();
  const address = about.tiles?.[0] ?? "";
  const side = 2 ** zoom;
  const [left, top] = min.map((v) => Math.floor(v * side)) as Point;
  const [right, bottom] = max.map((v) => Math.floor(v * side)) as Point;
  const wanted: Point[] = [];
  for (let x = left; x <= right; x++) for (let y = top; y <= bottom; y++) wanted.push([x, y]);
  return Promise.all(
    wanted.map(async ([x, y]) => {
      const url = address.replace("{z}", `${zoom}`).replace("{x}", `${x}`).replace("{y}", `${y}`);
      const tile = new Uint8Array(await (await read(url)).arrayBuffer());
      return use(tile, ([a, b]) => [(x + a) / side, (y + b) / side]);
    }),
  );
}

/** A line or the edge of an area in a tile, in parts of the tile's side (0 to 1). */
export type Shape = { kind: "line" | "area"; class: string; parts: Point[][] };

type Field = { no: number; value: number; bytes: Uint8Array };

function number(bytes: Uint8Array, at: { i: number }) {
  let [value, step, byte] = [0, 1, 0];
  do {
    byte = bytes[at.i++] ?? 0;
    value += (byte & 127) * step;
    step *= 128;
  } while (byte > 127);
  return value;
}

const NONE = new Uint8Array();

/** The fields of a protobuf message, in order. One of a kind it doesn't know ends the reading. */
function* fields(bytes: Uint8Array): Generator<Field> {
  const at = { i: 0 };
  while (at.i < bytes.length) {
    const key = number(bytes, at);
    const [no, kind] = [Math.floor(key / 8), key % 8];
    if (kind === 0) yield { no, value: number(bytes, at), bytes: NONE };
    else if (kind === 2) {
      const length = number(bytes, at);
      yield { no, value: 0, bytes: bytes.subarray(at.i, at.i + length) };
      at.i += length;
    } else if (kind === 1) at.i += 8;
    else if (kind === 5) at.i += 4;
    else return;
  }
}

function numbers(bytes: Uint8Array) {
  const at = { i: 0 };
  const all: number[] = [];
  while (at.i < bytes.length) all.push(number(bytes, at));
  return all;
}

const signed = (v: number) => (v % 2 ? -(v + 1) / 2 : v / 2);

/** A feature's drawing orders: 1 starts a part, 2 goes on with it, 7 closes it. */
function partsOf(orders: number[], extent: number) {
  const parts: Point[][] = [];
  let [x, y, i] = [0, 0, 0];
  while (i < orders.length) {
    const order = orders[i++] ?? 0;
    const what = order % 8;
    if (what === 7) continue;
    for (let n = Math.floor(order / 8); n > 0 && i < orders.length; n--) {
      x += signed(orders[i++] ?? 0);
      y += signed(orders[i++] ?? 0);
      if (what === 1) parts.push([]);
      parts.at(-1)?.push([x / extent, y / extent]);
    }
  }
  return parts;
}

const words = new TextDecoder();

type Layer = {
  extent: number;
  /** Its features, each with its fields and the tags it has, by name. */
  features: { own: Field[]; tags: () => Record<string, string> }[];
};

/** These layers of a tile. `wanted`: by its `class` and `subclass`, before the rest of it is read. */
function layersIn(
  tile: Uint8Array,
  layers: string[],
  wanted: (tags: Record<string, string>) => boolean = () => true,
): Record<string, Layer> {
  const found: Record<string, Layer> = {};
  for (const layer of fields(tile)) {
    if (layer.no !== 3) continue;
    const all = [...fields(layer.bytes)];
    const name = words.decode(all.find((f) => f.no === 1)?.bytes);
    if (!layers.includes(name)) continue;
    const keys = all.filter((f) => f.no === 3).map((f) => words.decode(f.bytes));
    const values = all.filter((f) => f.no === 4).map((f) => f.bytes);
    const said: (string | undefined)[] = [];
    const valueAt = (n = -1) => {
      said[n] ??= words.decode([...fields(values[n] ?? NONE)].find((v) => v.no === 1)?.bytes);
      return said[n];
    };
    const tagsOf = (pairs: number[], only: (key: string) => boolean) => {
      const tags: Record<string, string> = {};
      for (let i = 0; i < pairs.length; i += 2) {
        const key = keys[pairs[i] ?? -1];
        if (key && only(key)) tags[key] = valueAt(pairs[i + 1]) ?? "";
      }
      return tags;
    };
    const features = all
      .filter((f) => f.no === 2)
      .flatMap((f) => {
        const own = [...fields(f.bytes)];
        const pairs = numbers(own.find((x) => x.no === 2)?.bytes ?? NONE);
        return wanted(tagsOf(pairs, (key) => key === "class" || key === "subclass"))
          ? [{ own, tags: () => tagsOf(pairs, () => true) }]
          : [];
      });
    found[name] = { extent: all.find((f) => f.no === 5)?.value ?? 4096, features };
  }
  return found;
}

const kindOf = (own: Field[]) => own.find((x) => x.no === 3)?.value;
const partsIn = (own: Field[], extent: number) =>
  partsOf(numbers(own.find((x) => x.no === 4)?.bytes ?? NONE), extent);

/** The lines and areas of these layers, each with its `class`. */
export function shapesIn(tile: Uint8Array, layers: string[]): Record<string, Shape[]> {
  return Object.fromEntries(
    Object.entries(layersIn(tile, layers)).map(([name, { extent, features }]) => [
      name,
      features.flatMap(({ own, tags }): Shape[] => {
        const kind = kindOf(own);
        if (kind !== 2 && kind !== 3) return [];
        return [
          { kind: kind === 2 ? "line" : "area", class: tags().class ?? "", parts: partsIn(own, extent) },
        ];
      }),
    ]),
  );
}

/** A point in a tile: its number there, the layer it is from and all that is said of it. */
export type Dot = { id: number; layer: string; at: Point; tags: Record<string, string> };

/** The points of these layers whose `class` and `subclass` are wanted. */
export function dotsIn(
  tile: Uint8Array,
  layers: string[],
  wanted: (tags: Record<string, string>) => boolean,
): Dot[] {
  return Object.entries(layersIn(tile, layers, wanted)).flatMap(([layer, { extent, features }]) =>
    features.flatMap(({ own, tags }) => {
      const at = kindOf(own) === 1 ? partsIn(own, extent)[0]?.[0] : undefined;
      return at ? [{ id: own.find((x) => x.no === 1)?.value ?? 0, layer, at, tags: tags() }] : [];
    }),
  );
}
