import type { Fetch } from "../src/services/transitous";

/** A stand-in for Transitous: answers by path with the given JSON, and remembers what was asked. */
export function fakeTransitous(answers: Record<string, unknown>, status = 200) {
  const asked: Request[] = [];
  const fetcher: Fetch = async (request) => {
    asked.push(request);
    const path = new URL(request.url).pathname;
    const body = answers[path];
    if (body === undefined) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  };
  return { fetcher, asked };
}

export const GEOCODE = [
  {
    type: "STOP",
    id: "nl-OpenOV_stoparea:1",
    name: "Overtoom",
    lat: 52.36,
    lon: 4.87,
    country: "NL",
    modes: ["TRAM", "BUS"],
    areas: [
      { name: "Nederland", adminLevel: 2, matched: false },
      { name: "Noord-Holland", adminLevel: 4, matched: false },
      { name: "Amsterdam", adminLevel: 8, matched: false },
      { name: "Amsterdam", adminLevel: 10, matched: false },
    ],
    tokens: [],
    score: 1,
  },
  {
    type: "STOP",
    id: "rs-Beograd_1",
    name: "Overtoom",
    lat: 44.8,
    lon: 20.4,
    country: "RS",
    areas: [],
    tokens: [],
    score: 0.5,
  },
];

export const STOPTIMES = {
  place: { name: "Overtoom", lat: 52.36, lon: 4.87, tz: "Europe/Amsterdam" },
  previousPageCursor: "",
  nextPageCursor: "",
  stopTimes: [
    {
      place: {
        name: "Overtoom",
        lat: 52.36,
        lon: 4.87,
        departure: "2026-12-21T07:18:00Z",
        scheduledDeparture: "2026-12-21T07:15:00Z",
        track: "B",
      },
      mode: "TRAM",
      realTime: true,
      headsign: "Centraal Station",
      displayName: "2",
      routeShortName: "2",
      routeColor: "004699",
      routeTextColor: "FFFFFF",
      agencyName: "GVB",
      tripId: "t1",
      nextStops: [
        { name: "Dam", arrival: "2026-12-21T07:25:00Z" },
        { name: "Centraal Station", arrival: "2026-12-21T07:30:00Z" },
      ],
      cancelled: false,
      tripCancelled: false,
    },
    {
      place: {
        name: "Overtoom",
        lat: 52.36,
        lon: 4.87,
        departure: "2026-12-21T07:23:00Z",
        scheduledDeparture: "2026-12-21T07:23:00Z",
        track: "B",
      },
      mode: "TRAM",
      realTime: false,
      headsign: "Centraal Station",
      routeShortName: "2",
      agencyName: "GVB",
      cancelled: false,
      tripCancelled: false,
    },
  ],
};

export const PLAN = {
  from: { name: "Overtoom", lat: 52.36, lon: 4.87 },
  to: { name: "Utrecht Centraal", lat: 52.09, lon: 5.11 },
  direct: [],
  requestParameters: {},
  debugOutput: {},
  previousPageCursor: "",
  nextPageCursor: "",
  itineraries: [
    {
      id: "i1",
      duration: 2760,
      startTime: "2026-12-21T07:16:00Z",
      endTime: "2026-12-21T08:02:00Z",
      transfers: 1,
      legs: [
        {
          mode: "TRAM",
          from: { name: "Overtoom", lat: 0, lon: 0, track: "B", tz: "Europe/Amsterdam" },
          to: { name: "Amsterdam Centraal", lat: 0, lon: 0 },
          duration: 900,
          startTime: "2026-12-21T07:16:00Z",
          endTime: "2026-12-21T07:31:00Z",
          scheduledStartTime: "2026-12-21T07:16:00Z",
          scheduledEndTime: "2026-12-21T07:31:00Z",
          realTime: true,
          scheduled: false,
          displayName: "2",
          routeColor: "004699",
          headsign: "Centraal Station",
          intermediateStops: [{ name: "Leidseplein", lat: 0, lon: 0, departure: "2026-12-21T07:19:00Z" }],
          legGeometry: {},
        },
        {
          mode: "WALK",
          from: { name: "Amsterdam Centraal", lat: 0, lon: 0 },
          to: { name: "Amsterdam Centraal", lat: 0, lon: 0, track: "5" },
          duration: 480,
          distance: 310.4,
          startTime: "2026-12-21T07:31:00Z",
          endTime: "2026-12-21T07:39:00Z",
          scheduledStartTime: "2026-12-21T07:31:00Z",
          scheduledEndTime: "2026-12-21T07:39:00Z",
          realTime: false,
          scheduled: true,
          legGeometry: {},
        },
        {
          mode: "RAIL",
          from: { name: "Amsterdam Centraal", lat: 0, lon: 0, track: "5" },
          to: { name: "Utrecht Centraal", lat: 0, lon: 0 },
          duration: 1380,
          startTime: "2026-12-21T07:42:00Z",
          endTime: "2026-12-21T08:02:00Z",
          scheduledStartTime: "2026-12-21T07:39:00Z",
          scheduledEndTime: "2026-12-21T07:58:00Z",
          realTime: true,
          scheduled: false,
          displayName: "IC 3516",
          agencyName: "NS",
          alerts: [{ headerText: "Works between Utrecht and Den Bosch", descriptionText: "" }],
          legGeometry: {},
        },
      ],
    },
  ],
};

/** Tram 2's whole run, as /api/v6/trip answers for the first departure (t1): it is at Leidseplein now. */
export const TRIP = {
  id: "t1",
  duration: 1200,
  startTime: "2026-12-21T07:10:00Z",
  endTime: "2026-12-21T07:30:00Z",
  transfers: 0,
  legs: [
    {
      mode: "TRAM",
      from: { name: "Nieuw Sloten", lat: 0, lon: 0, tz: "Europe/Amsterdam" },
      to: { name: "Centraal Station", lat: 0, lon: 0 },
      duration: 1200,
      startTime: "2026-12-21T07:10:00Z",
      endTime: "2026-12-21T07:30:00Z",
      realTime: true,
      displayName: "2",
      routeColor: "004699",
      headsign: "Centraal Station",
      intermediateStops: [
        { name: "Leidseplein", lat: 0, lon: 0, departure: "2026-12-21T07:14:00Z" },
        { name: "Overtoom", lat: 0, lon: 0, departure: "2026-12-21T07:18:00Z" },
        { name: "Dam", lat: 0, lon: 0, departure: "2026-12-21T07:25:00Z" },
      ],
      legGeometry: {},
    },
  ],
};

/** What leaves around Station Zuid: a train, a metro, a tram that calls at both sides, a bus that ends there. */
const around = (
  mode: string,
  line: string,
  headsign: string,
  minute: string,
  place: { name: string; track?: string; stopId: string; arrival?: string },
  more: Record<string, unknown> = {},
) => ({
  mode,
  displayName: line,
  headsign,
  tripId: `${line}-${headsign}`,
  tripTo: { name: headsign },
  realTime: true,
  agencyName: mode.includes("RAIL") ? "NS" : "GVB",
  cancelled: false,
  tripCancelled: false,
  place: {
    departure: `2026-12-21T07:${minute}:00Z`,
    scheduledDeparture: `2026-12-21T07:${minute}:00Z`,
    ...place,
  },
  ...more,
});
const AT = { lat: 52.339, lon: 4.873 };
const METRO_SIDE = "Amsterdam, Station Zuid";
const WTC_SIDE = "Amsterdam, Station Zuid WTC-zijde";
export const ZUID = {
  place: { name: METRO_SIDE, ...AT, tz: "Europe/Amsterdam" },
  stopTimes: [
    around("REGIONAL_RAIL", "IC31", "Venlo", "17", { name: "Amsterdam Zuid", track: "1", stopId: "r1" }),
    around("SUBWAY", "52", "Noord", "18", { name: METRO_SIDE, stopId: "m1" }),
    around("TRAM", "5", "Westergasfabriek", "19", { name: METRO_SIDE, stopId: "t1" }),
    around("BUS", "461", "Zuidas", "20", { name: "Amsterdam, Benjamin Brittenstraat", stopId: "b1" }),
    around(
      "TRAM",
      "5",
      "Westergasfabriek",
      "21",
      { name: WTC_SIDE, track: "C", stopId: "t2" },
      // Its other side comes next, which is still Station Zuid.
      { nextStops: [{ name: WTC_SIDE, ...AT }, { name: "Amsterdam, Prinses Irenestraat" }] },
    ),
    around(
      "BUS",
      "346",
      "Amsterdam Station Zuid",
      "22",
      { name: METRO_SIDE, stopId: "b2", arrival: "2026-12-21T07:22:00Z" },
      { tripTo: { name: WTC_SIDE, ...AT } },
    ),
    around("REGIONAL_RAIL", "S44", "Utrecht Centraal", "24", {
      name: "Amsterdam Zuid",
      track: "2",
      stopId: "r2",
    }),
  ],
};
