// The Transport cards Claude shows in the chat (board ModernWidgetTransportStations): a stop as its sign with a
// column per direction, live where the operator shares times; and a journey as its times, a bar of its legs and a
// timeline. Drawn by the Hub from these parts; nothing in them posts a form.

import type { Widget } from "@roosterhill/connector";
import { journeyPart, journeyTimeline, shortName } from "./page";
import { stationPart } from "./station";
import type { Departure, Journey } from "./transitous";

/** A stop id as Transitous writes one (nl-OpenOV_stoparea:123): nothing in it but letters, digits and . _ : - */
const STOP_ID = /^[A-Za-z0-9._:-]{1,80}$/;

/** A stop's next departures, by direction: each platform's next three, with the stop each vehicle calls at next. */
export function departuresWidget(o: {
  stop: string;
  /** The stop's id: what the buttons name it by, since its name is the feed's text. */
  id: string;
  tz?: string | undefined;
  departures: Departure[];
  /** The next stop after this one, by the departure's trip id (looked up for the first on each platform). */
  next?: Map<string, string>;
  saved: boolean;
  now: Date;
}): Widget {
  const station = stationPart({
    name: shortName(o.stop),
    tz: o.tz,
    waiting: o.departures.map((dep) => ({ dep, next: dep.tripId ? o.next?.get(dep.tripId) : undefined })),
    now: o.now,
    perWay: 3,
    ways: 4,
    empty: "Nothing leaves from here soon.",
  });
  return {
    title: shortName(o.stop),
    plain: true,
    parts: [station],
    // The words sent to Claude as the Person's name the stop by its id, never by the feed's name for it.
    buttons: [
      ...(STOP_ID.test(o.id) ? [{ label: "Plan a journey", ask: `Plan a journey from stop ${o.id}.` }] : []),
      o.saved || !STOP_ID.test(o.id)
        ? { label: "Open Transport", main: true, href: "/c/transport" }
        : { label: "Save this stop", main: true, ask: `Save stop ${o.id} as one of my stops.` },
    ],
  };
}

/** The first journey found: from and to, its times, the bar and a short timeline of its rides and changes. */
export function journeyWidget(o: {
  from: string;
  to: string;
  /** The places as the planner was asked (stop ids or lat,lon), for the buttons. */
  fromPlace: string;
  toPlace: string;
  journey: Journey;
}): Widget {
  const places = (p: string) => STOP_ID.test(p) || /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(p);
  const ok = places(o.fromPlace) && places(o.toPlace);
  const from = shortName(o.from);
  const to = shortName(o.to);
  return {
    title: `${from} to ${to}`,
    plain: true,
    parts: [
      { ...journeyPart(o.journey), places: [from, to], big: true, rides: [] },
      { kind: "timeline", label: `${from} to ${to}`, items: journeyTimeline(o.journey, true) },
    ],
    buttons: ok
      ? [
          { label: "Later journeys", ask: `Show later journeys from ${o.fromPlace} to ${o.toPlace}.` },
          {
            label: "Save this route",
            main: true,
            ask: `Save the route from ${o.fromPlace} to ${o.toPlace}.`,
          },
        ]
      : [{ label: "Open Transport", main: true, href: "/c/transport" }],
  };
}
