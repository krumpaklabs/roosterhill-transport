// A made-up morning at ten to eight, as Transitous would answer it: what the drawings of Transport say. A test can turn
// something of it around: a late train, one that doesn't go, a night without any.
import type { Journey } from "../src/journeys/legs";
import type { NsPrices } from "../src/services/ns";
import { Transitous } from "../src/services/transitous";
import type { transportStoreFor } from "../src/store";

export const NOW = new Date("2026-12-24T06:50:00Z");
const TZ = "Europe/Amsterdam";

type Spot = [lat: number, lon: number];
type Raw = Record<string, unknown>;
type Store = ReturnType<typeof transportStoreFor>;

/** A minute of that morning, on the clock there. */
export const at = (clock: string) => {
  const [h, m] = clock.split(":").map(Number) as [number, number];
  return new Date(Date.UTC(2026, 11, 24, h - 1, m)).toISOString().replace(".000Z", "Z");
};
const inMinutes = (n: number) => new Date(NOW.getTime() + n * 60_000).toISOString().replace(".000Z", "Z");

export const HOME = { name: "Home", place: "52.329,4.929" };
const WHERE: Record<string, Spot> = {
  Home: [52.329, 4.929],
  "Amsterdam Science Park": [52.3529, 4.9483],
  "Diemen Zuid": [52.3302, 4.9559],
  Duivendrecht: [52.3233, 4.9367],
  "Amsterdam Bijlmer ArenA": [52.3122, 4.947],
  "Amsterdam Holendrecht": [52.2983, 4.9597],
  Abcoude: [52.2782, 4.9773],
  Breukelen: [52.1711, 4.9906],
  Maarssen: [52.1357, 5.0319],
  "Utrecht Zuilen": [52.1032, 5.0893],
  "Utrecht Centraal": [52.0894, 5.1101],
  "Amsterdam RAI": [52.3375, 4.8903],
  "Station Zuid": [52.3389, 4.873],
  "Amsterdam Zuid": [52.3389, 4.873],
  "Schiphol Airport": [52.3094, 4.7619],
  "Ede-Wageningen": [52.0276, 5.6724],
  "Arnhem Centraal": [51.9849, 5.9014],
  Strandvliet: [52.3215, 4.9465],
  "Van der Madeweg": [52.3296, 4.9303],
  Dam: [52.3731, 4.8926],
};
const spot = (name: string) => {
  const [lat, lon] = WHERE[name] ?? [52.35, 4.9];
  return { lat, lon };
};
const IDS: Record<string, string> = {
  Duivendrecht: "nl-OpenOV_stoparea:duivendrecht",
  "Station Zuid": "nl-OpenOV_stoparea:zuid",
  "Utrecht Centraal": "nl-OpenOV_stoparea:utrecht",
  "Arnhem Centraal": "nl-OpenOV_stoparea:arnhem",
  Strandvliet: "nl-OpenOV_stoparea:strandvliet",
  Dam: "nl-OpenOV_stoparea:dam",
};
const id = (name: string) => IDS[name] ?? `nl-OpenOV_${name.toLowerCase().replace(/\W+/g, "-")}`;
export const STOPS = Object.fromEntries(
  ["Duivendrecht", "Station Zuid", "Dam", "Strandvliet", "Schiphol Airport"].map((name) => [
    name,
    { id: id(name), name, ...spot(name), country: "NL" },
  ]),
);

/** Points in Google's polyline code, at six decimals. */
function shape(spots: Spot[]): string {
  let out = "";
  const put = (v: number) => {
    let n = v < 0 ? -v * 2 - 1 : v * 2;
    while (n >= 32) {
      out += String.fromCharCode((n % 32) + 32 + 63);
      n = Math.floor(n / 32);
    }
    out += String.fromCharCode(n + 63);
  };
  let [lat, lon] = [0, 0];
  for (const [a, b] of spots.map(([x, y]) => [Math.round(x * 1e6), Math.round(y * 1e6)] as Spot)) {
    put(a - lat);
    put(b - lon);
    [lat, lon] = [a, b];
  }
  return out;
}

type Line = { mode: string; name: string; color?: string; text?: string; agency?: string };
const NS = { mode: "REGIONAL_RAIL", agency: "NS" };
const LINES: Record<string, Line> = {
  SPR: { ...NS, name: "S44" },
  IC: { ...NS, name: "IC35" },
  "50": { mode: "SUBWAY", name: "50", color: "0f7a43", text: "ffffff" },
  "52": { mode: "SUBWAY", name: "52", color: "7fc6e6", text: "10222b" },
  "53": { mode: "SUBWAY", name: "53", color: "c8202f", text: "ffffff" },
  "54": { mode: "SUBWAY", name: "54", color: "ffd200", text: "1d1d1f" },
  "5": { mode: "TRAM", name: "5", color: "9c4a6c", text: "ffffff" },
  "25": { mode: "TRAM", name: "25", color: "2d5b9a", text: "ffffff" },
  "41": { mode: "BUS", name: "41", color: "cfd3d8", text: "1d1d1f" },
  "66": { mode: "BUS", name: "66", color: "cfd3d8", text: "1d1d1f" },
  "78": { mode: "BUS", name: "78", color: "5f6b2d", text: "ffffff" },
  E1: { mode: "BUS", name: "E1", color: "4a5f80", text: "ffffff" },
};
const looks = (line: string) => {
  const l = LINES[line] as Line;
  return {
    mode: l.mode,
    displayName: l.name,
    ...(l.color ? { routeColor: l.color, routeTextColor: l.text } : {}),
    agencyName: l.agency ?? "GVB",
  };
};

/** What is different from the usual morning, by a ride's id. */
export type Change = { late?: number; track?: string; cancelled?: true; notice?: Raw };
export type Changes = Record<string, Change>;

type Call = [name: string, clock: string, track?: string];
type Ride = { line: string; to: string; calls: Call[]; id: string; notice?: Raw };

const plus = (iso: string, minutes: number) =>
  new Date(Date.parse(iso) + minutes * 60_000).toISOString().replace(".000Z", "Z");

function ride({ line, to, calls, id: tripId, notice }: Ride, changes: Changes): Raw {
  const { late = 0, track, cancelled, notice: said } = changes[tripId] ?? {};
  // Another track is where one gets on: the first of its calls that has a track.
  const changed = calls.find((c) => c[2]);
  const place = ([name, clock, on]: Call) => ({
    name,
    stopId: id(name),
    ...spot(name),
    tz: TZ,
    departure: plus(at(clock), late),
    arrival: plus(at(clock), late),
    scheduledArrival: at(clock),
    track: changed?.[0] === name ? (track ?? on) : on,
  });
  const [first, last] = [calls[0] as Call, calls.at(-1) as Call];
  const alert = said ?? notice;
  return {
    ...looks(line),
    tripId,
    headsign: to,
    from: place(first),
    to: place(last),
    startTime: plus(at(first[1]), late),
    endTime: plus(at(last[1]), late),
    scheduledStartTime: at(first[1]),
    scheduledEndTime: at(last[1]),
    duration: (Date.parse(at(last[1])) - Date.parse(at(first[1]))) / 1000,
    realTime: true,
    cancelled: cancelled ?? false,
    intermediateStops: calls.slice(1, -1).map((c) => place(c)),
    legGeometry: { points: shape(calls.map(([name]) => WHERE[name] ?? [0, 0])), precision: 6 },
    ...(alert ? { alerts: [alert] } : {}),
  };
}

const walk = (from: string, to: string, start: string, minutes: number, distance: number): Raw => ({
  mode: "WALK",
  from: { name: from, ...spot(from), tz: TZ },
  to: { name: to, ...spot(to), tz: TZ },
  startTime: at(start),
  endTime: plus(at(start), minutes),
  duration: minutes * 60,
  distance,
  legGeometry: { points: shape([WHERE[from] ?? [0, 0], WHERE[to] ?? [0, 0]]), precision: 6 },
});

const way = (legs: Raw[]): Raw => {
  const [start, end] = [String(legs[0]?.startTime), String(legs.at(-1)?.endTime)];
  return {
    startTime: start,
    endTime: end,
    duration: (Date.parse(end) - Date.parse(start)) / 1000,
    transfers: Math.max(0, legs.filter((l) => l.mode !== "WALK").length - 1),
    legs,
  };
};

/** The Sprinter's way on from Duivendrecht, by minutes after it leaves there. */
const SOUTH: [string, number][] = [
  ["Duivendrecht", 0],
  ["Amsterdam Bijlmer ArenA", 3],
  ["Amsterdam Holendrecht", 6],
  ["Abcoude", 9],
  ["Breukelen", 15],
  ["Maarssen", 19],
  ["Utrecht Zuilen", 21],
  ["Utrecht Centraal", 24],
];
const later = (clock: string, minutes: number) => {
  const [h, m] = clock.split(":").map(Number) as [number, number];
  const all = h * 60 + m + minutes;
  return `${String(Math.floor(all / 60)).padStart(2, "0")}:${String(all % 60).padStart(2, "0")}`;
};
const sprinter = (leaves: string): Ride => ({
  line: "SPR",
  to: "Utrecht Centraal",
  id: `spr-${leaves}`,
  calls: SOUTH.map(
    ([name, m]) => [name, later(leaves, m), m === 0 ? "4" : m === 24 ? "7" : undefined] as Call,
  ),
});
const intercity = (leaves: string, takes = 27): Ride => ({
  line: "IC",
  to: "Utrecht Centraal",
  id: `ic-${leaves}`,
  calls: [
    ["Duivendrecht", leaves, "3"],
    ["Utrecht Centraal", later(leaves, takes), "5"],
  ],
});

const FEWER = {
  headerText: "Fewer trains, Friday",
  descriptionText: "Between Utrecht and Arnhem 2 trains an hour run instead of 6.",
  impactPeriod: [{ start: "2026-12-25T05:00:00Z", end: "2026-12-25T22:59:00Z" }],
};

function waysTo(place: string, changes: Changes): Raw[] {
  const go = (r: Ride) => ride(r, changes);
  const home = (start: string, minutes = 9) => walk("Home", "Duivendrecht", start, minutes, 700);
  if (place === id("Utrecht Centraal"))
    return [
      way([home("08:02"), go(sprinter("08:12"))]),
      way([home("08:12"), go(intercity("08:23"))]),
      way([
        walk("Home", "Van der Madeweg", "07:58", 4, 300),
        go({
          line: "50",
          to: "Gein",
          id: "50-0803",
          calls: [
            ["Van der Madeweg", "08:03", "1"],
            ["Duivendrecht", "08:05"],
            ["Amsterdam Bijlmer ArenA", "08:09"],
          ],
        }),
        walk("Amsterdam Bijlmer ArenA", "Amsterdam Bijlmer ArenA", "08:09", 4, 200),
        go({
          line: "IC",
          to: "Utrecht Centraal",
          id: "ic-bijlmer",
          calls: [
            ["Amsterdam Bijlmer ArenA", "08:29", "4"],
            ["Utrecht Centraal", "08:51", "7"],
          ],
        }),
      ]),
      way([home("08:32"), go(sprinter("08:42"))]),
      way([home("08:42"), go(intercity("08:53"))]),
    ];
  if (place === id("Station Zuid"))
    return [
      way([
        walk("Home", "Van der Madeweg", "07:58", 4, 300),
        go({
          line: "50",
          to: "Isolatorweg",
          id: "50-gym",
          calls: [
            ["Van der Madeweg", "08:03", "1"],
            ["Amsterdam RAI", "08:09"],
            ["Station Zuid", "08:12"],
          ],
        }),
      ]),
    ];
  if (place === id("Arnhem Centraal"))
    return [
      way([
        home("09:02"),
        go({ ...sprinter("09:12"), id: "spr-arnhem" }),
        walk("Utrecht Centraal", "Utrecht Centraal", "09:36", 4, 180),
        go({
          line: "IC",
          to: "Nijmegen",
          id: "ic-arnhem",
          notice: FEWER,
          calls: [
            ["Utrecht Centraal", "09:44", "15"],
            ["Ede-Wageningen", "10:40"],
            ["Arnhem Centraal", "11:12", "6"],
          ],
        }),
      ]),
    ];
  if (place === id("Schiphol Airport"))
    return [
      way([
        go({ ...sprinter("08:12"), id: "spr-schiphol" }),
        walk("Utrecht Centraal", "Utrecht Centraal", "08:36", 3, 180),
        go({
          line: "IC",
          to: "Schiphol Airport",
          id: "ic-schiphol",
          calls: [
            ["Utrecht Centraal", "08:41", "1"],
            ["Schiphol Airport", "08:55", "3"],
          ],
        }),
      ]),
      ...[
        ["08:56", "09:08"],
        ["09:11", "09:23"],
      ].map(([leaves, there]) =>
        way([
          go({
            line: "IC",
            to: "Schiphol Airport",
            id: `ic-${leaves}`,
            calls: [
              ["Utrecht Centraal", leaves as string, "1"],
              ["Schiphol Airport", there as string, "3"],
            ],
          }),
        ]),
      ),
    ];
  return [];
}

type Leaves = [
  line: string,
  to: string,
  minutes: number,
  more?: { track?: string; late?: number; next?: string; id?: string; quay?: string },
];
const every = (n: number, first: number, make: (m: number) => Leaves) =>
  [first, first + n, first + 2 * n].filter((m) => m < 80).map(make);

const DUIVENDRECHT: Leaves[] = [
  ...every(30, 9, (m) => ["SPR", "Schiphol Airport", m, { track: "2", ...(m === 9 ? { late: 2 } : {}) }]),
  ...every(30, 22, (m) => [
    "SPR",
    "Utrecht Centraal",
    m,
    { track: "4", id: m === 22 ? "spr-08:12" : `spr-${m}` },
  ]),
  ...every(30, 27, (m) => ["IC", "Utrecht Centraal", m, { track: "3" }]),
  ...every(30, 42, (m) => ["IC", "Nijmegen", m, { track: "3" }]),
  ...every(10, 4, (m) => ["50", "Gein", m, { track: "2", next: "Strandvliet" }]),
  ...every(10, 3, (m) => ["50", "Isolatorweg", m, { track: "1", next: "Van der Madeweg" }]),
  ...every(10, 6, (m) => ["53", "Gaasperplas", m, { track: "2", next: "Venserpolder" }]),
  ...every(10, 8, (m) => ["54", "Centraal Station", m, { track: "1", next: "Van der Madeweg" }]),
  ...every(15, 5, (m) => ["41", "Muiderpoortstation", m, { quay: "a", next: "Astronautenweg" }]),
  ...every(20, 12, (m) => ["66", "IJburg", m, { quay: "b", next: "Rijksstraatweg" }]),
];
const ZUID: Leaves[] = [
  ...every(30, 14, (m) => ["IC", "Den Haag Centraal", m, { track: "3" }]),
  ...every(20, 11, (m) => ["66", "IJburg", m, { quay: "b", next: "De Boelelaan" }]),
  ...every(10, 1, (m) => ["5", "Westergas", m, { quay: "n", next: "Prinses Irenestraat" }]),
  ...every(12, 0, (m) => ["25", "Centraal Station", m, { quay: "n", next: "Prinses Irenestraat" }]),
  ...every(10, 8, (m) => ["25", "Uithoorn Centrum", m, { quay: "s", next: "Station Zuid, west side" }]),
  ...every(10, 12, (m) => ["5", "Amstelveen Stadshart", m, { quay: "s", next: "Station Zuid, west side" }]),
  ...every(6, 3, (m) => ["52", "Noord", m, { next: "Europaplein" }]),
];
const DAM: Leaves[] = [
  ...every(15, 8, (m) => ["5", "Station RAI", m, { quay: "r", next: "Rokin" }]),
  ...every(15, 4, (m) => ["25", "Westergas", m, { quay: "r", next: "Rokin" }]),
  ...every(10, 5, (m) => ["25", "Centraal Station", m, { quay: "c", next: "Centraal Station" }]),
  ...every(10, 10, (m) => ["5", "Centraal Station", m, { quay: "c", next: "Centraal Station" }]),
  ...every(20, 6, (m) => ["41", "Muiderpoortstation", m, { quay: "a", next: "Nieuwmarkt" }]),
];
const STRANDVLIET: Leaves[] = [
  ...every(10, 4, (m) => ["50", "Gein", m, { track: "2", next: "Amsterdam Bijlmer ArenA" }]),
  ...every(10, 7, (m) => ["50", "Isolatorweg", m, { track: "1", next: "Duivendrecht" }]),
  ...every(10, 9, (m) => ["54", "Gein", m, { track: "2", next: "Amsterdam Bijlmer ArenA" }]),
];
/** Serbia has no live times. */
const SAJAM: Leaves[] = [
  ...every(15, 4, (m) => ["78", "Banjica 2", m, { next: "Mostar" }]),
  ...every(15, 9, (m) => ["E1", "Dorćol", m, { next: "Mostar" }]),
];

export type Scene = {
  changes?: Changes;
  /** Nothing goes: the first Sprinter is at this time (05:42). */
  night?: string;
  /** No operator says how it runs. */
  timetable?: boolean;
  /** No journey is found at this time of day; the first one is tomorrow's. */
  noWay?: boolean;
  /** The planner doesn't answer. */
  down?: boolean;
};

function departure(name: string, [line, to, minutes, more = {}]: Leaves, scene: Scene): Raw {
  const { track, late = 0, next, quay } = more;
  const tripId = more.id ?? `${line}-${to}-${minutes}`;
  return {
    ...looks(line),
    headsign: to,
    tripId,
    tripTo: { name: to },
    realTime: !scene.timetable,
    cancelled: scene.changes?.[tripId]?.cancelled ?? false,
    tripCancelled: false,
    place: {
      name,
      ...spot(name),
      stopId: `${name}-${quay ?? track ?? line}`,
      ...(track ? { track } : {}),
      departure: inMinutes(minutes),
      scheduledDeparture: inMinutes(minutes - late),
    },
    ...(next ? { nextStops: [{ name: next, ...spot(next), arrival: inMinutes(minutes + 2) }] } : {}),
  };
}

function leaving(stopId: string, n: string | null, scene: Scene): Raw {
  const [name, all, tz]: [string, Leaves[], string] = stopId.startsWith("rs-")
    ? ["Sajam", SAJAM, "Europe/Belgrade"]
    : stopId === id("Station Zuid")
      ? ["Station Zuid", ZUID, TZ]
      : stopId === id("Dam")
        ? ["Dam", DAM, TZ]
        : stopId === id("Strandvliet")
          ? ["Strandvliet", STRANDVLIET, TZ]
          : ["Duivendrecht", DUIVENDRECHT, TZ];
  const place = { name, ...spot(name), tz };
  if (scene.night) {
    const first = departure(name, ["SPR", "Utrecht Centraal", 0, { track: "4" }], scene);
    const time = plus(at(scene.night), 0);
    const one = { ...first, place: { ...(first.place as Raw), departure: time, scheduledDeparture: time } };
    return { place, stopTimes: n === "1" ? [one] : [] };
  }
  const soon = [...all].sort((a, b) => a[2] - b[2]).map((d) => departure(name, d, scene));
  return { place, stopTimes: n === "1" ? soon.slice(0, 1) : soon };
}

const FIRST_STOPS: Call[] = [
  ["Amsterdam Science Park", "07:48"],
  ["Diemen Zuid", "08:05"],
];
/** A vehicle's whole run. */
function trip(tripId: string, changes: Changes): Raw | undefined {
  const all = ["Utrecht Centraal", "Station Zuid", "Arnhem Centraal", "Schiphol Airport"]
    .flatMap((to) => waysTo(id(to), changes))
    .flatMap((w) => w.legs as Raw[]);
  if (tripId === "spr-08:12") {
    const usual = sprinter("08:12");
    return { legs: [ride({ ...usual, calls: [...FIRST_STOPS, ...usual.calls] }, changes)] };
  }
  const leg = all.find((l) => l.tripId === tripId);
  return leg && { legs: [leg] };
}

/** The stations in a part of the map. */
const inSight = (min: string, max: string) => {
  const [low, high] = [min, max].map((v) => v.split(",").map(Number));
  const between = (v: number, i: number) => v >= (low?.[i] ?? 0) && v <= (high?.[i] ?? 0);
  return Object.entries(WHERE)
    .filter(([name, at]) => name !== "Home" && at.every(between))
    .map(([name]) => ({ stopId: id(name), name, ...spot(name), modes: ["SUBWAY"] }));
};

const found = (name: string, modes: string[], town = "Amsterdam", type = "STOP"): Raw => ({
  type,
  id: id(name),
  name,
  ...spot(name),
  country: "NL",
  modes,
  areas: [{ name: town, adminLevel: 8, default: true }],
});
const SEARCHED = [
  found("Dam", ["TRAM"]),
  found("Dam, Paleisstraat", ["TRAM"]),
  found("Duivendrecht", ["REGIONAL_RAIL", "SUBWAY", "BUS"]),
  found("Utrecht Centraal", ["REGIONAL_RAIL", "TRAM", "BUS"], "Utrecht"),
];

/** Transitous on that morning. */
export function madeUpPlanner(scene: Scene = {}) {
  const changes = scene.changes ?? {};
  return new Transitous(async (request) => {
    const { pathname, searchParams: q } = new URL(request.url);
    const answer = () => {
      if (scene.down) return undefined;
      if (pathname.endsWith("/stoptimes")) return leaving(q.get("stopId") ?? "", q.get("n"), scene);
      if (pathname.endsWith("/trip")) return trip(q.get("tripId") ?? "", changes);
      if (pathname.endsWith("/map/stops")) return inSight(q.get("min") ?? "", q.get("max") ?? "");
      if (pathname.endsWith("/geocode")) {
        const text = (q.get("text") ?? "").toLowerCase();
        return SEARCHED.filter((s) => text !== "utrecht centraal" || s.name === "Utrecht Centraal");
      }
      if (!pathname.endsWith("/plan")) return undefined;
      const morning = Date.parse(q.get("time") ?? "") - NOW.getTime() > 12 * 3_600_000;
      const asked = Date.parse(q.get("time") ?? "") || 0;
      const legsOf = (w: Raw) => w.legs as Raw[];
      // From a stop itself nobody walks there first.
      const atStop = Object.values(STOPS).some((stop) => stop.id === q.get("fromPlace"));
      const all = waysTo(q.get("toPlace") ?? "", changes)
        .map((w) => (atStop && legsOf(w)[0]?.mode === "WALK" ? way(legsOf(w).slice(1)) : w))
        .filter((w) => Date.parse(String(w.startTime)) >= asked);
      const [usual] = waysTo(q.get("toPlace") ?? "", changes);
      const next = usual && {
        ...usual,
        startTime: "2026-12-25T04:42:00Z",
      };
      return {
        itineraries: scene.noWay ? (morning && next ? [next] : []) : all,
        previousPageCursor: "EARLIER",
        nextPageCursor: "LATER",
      };
    };
    const body = answer();
    return body
      ? new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })
      : new Response("", { status: 503 });
  });
}

/** €9.20 for every train that goes on to Utrecht. */
export const madeUpPrices = {
  price: async (journeys: Journey[]) => {
    for (const j of journeys) {
      const train = j.legs.find((l) => l.agency === "NS");
      if (train) train.fare = { cents: 920 };
    }
  },
} as unknown as NsPrices;

/** A Person in the Netherlands with two stops and four destinations. */
export async function commuter(store: Store) {
  await store.setCountry("BE");
  await store.setCountry("RS");
  await store.setCountry("NL");
  for (const name of ["Duivendrecht", "Station Zuid"]) {
    const stop = STOPS[name];
    if (stop) await store.saveStop(stop);
  }
  await store.saveDestination({
    name: HOME.name,
    to: { name: "Kerkstraat 12", place: HOME.place },
    country: "NL",
  });
  for (const [name, to] of [
    ["Work", "Utrecht Centraal"],
    ["Gym", "Station Zuid"],
    ["Parents", "Arnhem Centraal"],
  ] as const)
    await store.saveDestination({ name, to: { name: to, place: id(to), at: spot(to) }, country: "NL" });
  await store.changeStop(id("Duivendrecht"), { show: { first: "Train" } });
  await store.setMemo(
    "travel",
    JSON.stringify({ off: ["ferry"], walk: 15, changes: 2, extra: 0, stepFree: false }),
  );
  await store.changeStop(id("Station Zuid"), { show: { first: "Tram" } });
  await store.setMemo("live", JSON.stringify({ NL: true, RS: false, BE: true }));
  await store.setMemo(
    "used",
    JSON.stringify([
      {
        name: "Duivendrecht",
        place: id("Duivendrecht"),
        at: spot("Duivendrecht"),
        detail: "Train, metro, bus",
      },
      {
        name: "Schiphol Airport",
        place: id("Schiphol Airport"),
        at: spot("Schiphol Airport"),
        detail: "Train, bus",
      },
    ]),
  );
  return store;
}
