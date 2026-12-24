// Reads OpenFreeMap's map tiles (Mapbox Vector Tiles, a protobuf): only what a small map of streets needs.

/** A line or the edge of an area in a tile, in parts of the tile's side (0 to 1). */
export type Shape = { kind: "line" | "area"; class: string; parts: [x: number, y: number][][] };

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
  const parts: [number, number][][] = [];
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

/** The lines and areas of these layers, each with its `class`. */
export function shapesIn(tile: Uint8Array, layers: string[]): Record<string, Shape[]> {
  const found: Record<string, Shape[]> = {};
  for (const layer of fields(tile)) {
    if (layer.no !== 3) continue;
    const all = [...fields(layer.bytes)];
    const name = words.decode(all.find((f) => f.no === 1)?.bytes);
    if (!layers.includes(name)) continue;
    const extent = all.find((f) => f.no === 5)?.value ?? 4096;
    const classAt = all.filter((f) => f.no === 3).findIndex((f) => words.decode(f.bytes) === "class");
    const values = all
      .filter((f) => f.no === 4)
      .map((f) => words.decode([...fields(f.bytes)].find((v) => v.no === 1)?.bytes));
    found[name] = all
      .filter((f) => f.no === 2)
      .flatMap((f): Shape[] => {
        const own = [...fields(f.bytes)];
        const kind = own.find((x) => x.no === 3)?.value;
        if (kind !== 2 && kind !== 3) return [];
        const tags = numbers(own.find((x) => x.no === 2)?.bytes ?? NONE);
        const tag = tags.findIndex((t, i) => i % 2 === 0 && t === classAt);
        return [
          {
            kind: kind === 2 ? "line" : "area",
            class: tag < 0 ? "" : (values[tags[tag + 1] ?? -1] ?? ""),
            parts: partsOf(numbers(own.find((x) => x.no === 4)?.bytes ?? NONE), extent),
          },
        ];
      });
  }
  return found;
}
