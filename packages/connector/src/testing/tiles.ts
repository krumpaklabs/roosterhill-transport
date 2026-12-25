// Writes made-up map tiles, as OpenFreeMap sends them, for the tests of what reads them (things/tiles.ts).
import type { MapSpot } from "../places";
import { type Point, TILES, world } from "../things/tiles";

const words = (s: string) => [...new TextEncoder().encode(s)];
const size = (n: number): number[] => (n < 128 ? [n] : [(n % 128) + 128, ...size(Math.floor(n / 128))]);
const part = (no: number, bytes: number[]) => [no * 8 + 2, ...size(bytes.length), ...bytes];
const whole = (no: number, n: number) => [no * 8, ...size(n)];
const step = (n: number) => size(n < 0 ? -n * 2 - 1 : n * 2);
const EXTENT = 4096;

type Feature = { id?: number; points: Point[]; tags: Record<string, string> };

/** A tile's layer with these features, their points from 0 to 1: one point is a point, more are a line. */
export function tileOf(layer: string, features: Feature[]): Uint8Array<ArrayBuffer> {
  const tags = features.flatMap((f) => Object.entries(f.tags));
  const [keys, values] = [[...new Set(tags.map(([k]) => k))], [...new Set(tags.map(([, v]) => v))]];
  const drawn = (points: Point[]) => {
    let [x, y] = [0, 0];
    const moves = points.map(([a, b]) => {
      const [to, down] = [Math.round(a * EXTENT), Math.round(b * EXTENT)];
      const move = [...step(to - x), ...step(down - y)];
      [x, y] = [to, down];
      return move;
    });
    const [first = [], ...rest] = moves;
    return [9, ...first, ...(rest.length ? [...size(rest.length * 8 + 2), ...rest.flat()] : [])];
  };
  return new Uint8Array(
    part(3, [
      ...part(1, words(layer)),
      ...features.flatMap((f) =>
        part(2, [
          ...whole(1, f.id ?? 0),
          ...part(
            2,
            Object.entries(f.tags).flatMap(([k, v]) => [
              ...size(keys.indexOf(k)),
              ...size(values.indexOf(v)),
            ]),
          ),
          ...whole(3, f.points.length > 1 ? 2 : 1),
          ...part(4, drawn(f.points)),
        ]),
      ),
      ...keys.flatMap((k) => part(3, words(k))),
      ...values.flatMap((v) => part(4, part(1, words(v)))),
      ...whole(5, EXTENT),
    ]),
  );
}

/** Answers like OpenFreeMap does, with these places on its map. */
export function madeUpMap(places: { id: number; at: MapSpot; tags: Record<string, string> }[]) {
  return async (address: RequestInfo | URL): Promise<Response> => {
    const url = String(address);
    if (url.endsWith("/planet"))
      return Response.json({ tiles: [`https://${TILES}/planet/today/{z}/{x}/{y}.pbf`] });
    const [z = 0, x = 0, y = 0] = (/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(url) ?? []).slice(1).map(Number);
    const here = places.flatMap(({ id, at, tags }) => {
      const [a, b] = world(at).map((v) => v * 2 ** z) as Point;
      return Math.floor(a) === x && Math.floor(b) === y
        ? [{ id, tags, points: [[a - x, b - y] as Point] }]
        : [];
    });
    return new Response(tileOf("poi", here));
  };
}
