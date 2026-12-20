// NS (Nederlandse Spoorwegen) train prices, from NS's own Reisinformatie API (https://apiportal.ns.nl). Transitous
// plans the journey; NS says what its trains on it cost. Only the price is asked: from one station to another at the
// time the journey's train leaves. The key is the deploy's secret NS_API_KEY, sent in a header, never in a URL.

import type { Fetch, Journey, Leg } from "./transitous";

const BASE = "https://gateway.apiportal.ns.nl/reisinformatie-api/api";

/** An NS station: its code (ASD), every name it goes by, and where it is. */
export type Station = { code: string; names: string[]; lat: number; lon: number };

/** What a ride on NS trains costs: whole cents, for one adult in second class without a discount. */
export type Fare = { cents: number };

type Raw = Record<string, unknown>;

/** "Amsterdam Centraal", "amsterdam-centraal" and "Amsterdam C." all read the same. */
const plain = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Metres between two points, near enough for "the station at this spot". */
function metres(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const k = Math.PI / 180;
  const x = (b.lon - a.lon) * k * Math.cos(((a.lat + b.lat) / 2) * k);
  const y = (b.lat - a.lat) * k;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** A leg on an NS train: Transitous names NS as the agency of its trains. */
export const isNsTrain = (leg: Leg) =>
  leg.mode !== "WALK" && /^NS( |$)|Nederlandse Spoorwegen/i.test(leg.agency ?? "");

// The station list changes a few times a year: kept for a day in this isolate, besides the cache.
let stationsMemo: { at: number; stations: Station[] } | undefined;

/** Drops the kept station list (tests, which each bring their own). */
export const forgetStations = () => {
  stationsMemo = undefined;
};

export class NsPrices {
  constructor(
    private readonly key: string,
    private readonly fetcher: Fetch = (r) => fetch(r),
  ) {}

  private async get(path: string, params: Record<string, string>): Promise<unknown> {
    const url = new URL(`${BASE}${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const response = await this.fetcher(
      new Request(url, { headers: { "Ocp-Apim-Subscription-Key": this.key, Accept: "application/json" } }),
    );
    if (!response.ok) throw new Error(`NS answered ${response.status}.`);
    return response.json();
  }

  /** Every NS station in the Netherlands. */
  async stations(now = Date.now()): Promise<Station[]> {
    if (stationsMemo && now - stationsMemo.at < 86_400_000) return stationsMemo.stations;
    const raw = (await this.get("/v2/stations", { countryCodes: "NL" })) as Raw;
    const stations = (Array.isArray(raw?.payload) ? (raw.payload as Raw[]) : []).flatMap((s): Station[] => {
      const code = typeof s.code === "string" ? s.code : undefined;
      const lat = typeof s.lat === "number" ? s.lat : undefined;
      const lon = typeof s.lng === "number" ? s.lng : undefined;
      if (!code || lat === undefined || lon === undefined) return [];
      const namen = (s.namen ?? {}) as Raw;
      const names = [
        namen.lang,
        namen.middel,
        namen.kort,
        ...(Array.isArray(s.synoniemen) ? s.synoniemen : []),
      ]
        .filter((x): x is string => typeof x === "string")
        .map(plain);
      return [{ code, names, lat, lon }];
    });
    if (stations.length) stationsMemo = { at: now, stations };
    return stations;
  }

  /** The station a leg starts or ends at: by its name, else the nearest within 500 m of where it is. */
  static find(
    stations: Station[],
    place: { name: string; lat?: number | undefined; lon?: number | undefined },
  ) {
    const name = plain(place.name);
    const named = stations.find((s) => s.names.includes(name));
    if (named) return named;
    const { lat, lon } = place;
    if (lat === undefined || lon === undefined) return undefined;
    let best: Station | undefined;
    let bestM = 500;
    for (const s of stations) {
      const m = metres(s, { lat, lon });
      if (m < bestM) {
        best = s;
        bestM = m;
      }
    }
    return best;
  }

  /** What NS charges from one station to another for the train leaving at `at`; undefined when it doesn't say. */
  async fare(from: string, to: string, at: string): Promise<Fare | undefined> {
    const raw = (await this.get("/v3/trips", { fromStation: from, toStation: to, dateTime: at })) as Raw;
    const want = Date.parse(at);
    const trips = (Array.isArray(raw?.trips) ? (raw.trips as Raw[]) : []).flatMap((t) => {
      const legs = Array.isArray(t.legs) ? (t.legs as Raw[]) : [];
      const leaves = Date.parse(String(((legs[0]?.origin ?? {}) as Raw).plannedDateTime ?? ""));
      const cents = ((t.productFare ?? {}) as Raw).priceInCents;
      return typeof cents === "number" && Number.isFinite(leaves)
        ? [{ off: Math.abs(leaves - want), cents }]
        : [];
    });
    const best = trips.sort((a, b) => a.off - b.off)[0];
    return best ? { cents: best.cents } : undefined;
  }

  /**
   * Puts a fare on the first leg of each run of NS trains in these journeys (changing between NS trains, even with a
   * walk across the station, is one ticket). Anything NS can't price is left without one; nothing here fails a page.
   */
  async price(journeys: Journey[]): Promise<void> {
    if (!journeys.some((j) => j.legs.some(isNsTrain))) return;
    const stations = await this.stations().catch(() => [] as Station[]);
    if (!stations.length) return;
    const runs: Leg[][] = [];
    for (const j of journeys) {
      let run: Leg[] = [];
      for (const leg of j.legs) {
        if (isNsTrain(leg)) run.push(leg);
        else if (leg.mode !== "WALK" && run.length) {
          runs.push(run);
          run = [];
        }
      }
      if (run.length) runs.push(run);
    }
    await Promise.all(
      runs.map(async (run) => {
        const first = run[0] as Leg;
        const last = run[run.length - 1] as Leg;
        const from = NsPrices.find(stations, first.from);
        const to = NsPrices.find(stations, last.to);
        if (!from || !to || from.code === to.code) return;
        const fare = await this.fare(from.code, to.code, first.from.time).catch(() => undefined);
        if (fare) first.fare = fare;
      }),
    );
  }
}
