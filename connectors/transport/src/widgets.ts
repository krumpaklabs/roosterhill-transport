// The Transport card Claude shows in the chat (board ModernWidgetTransport): a stop's next departures, live where
// the operator shares them. Drawn by the Hub from these parts; nothing in it posts a form.

import type { Row, Widget } from "@roosterhill/connector";
import { badge, clockAt, modesText, operator, RAIL, rideTitle } from "./page";
import { type Departure, minutesBetween } from "./transitous";

/** "in 3 min", "now", or nothing once it is an hour away (the time says it). */
function inWords(iso: string, now: Date) {
  const m = minutesBetween(now.toISOString(), iso);
  if (m === undefined || m >= 60) return undefined;
  return m <= 0 ? "now" : `in ${m} min`;
}

/** A stop's next departures: the line's badge, where it goes and from which platform, the time and how soon. */
export function departuresWidget(o: {
  stop: string;
  tz?: string | undefined;
  departures: Departure[];
  saved: boolean;
  now: Date;
}): Widget {
  const shown = o.departures.slice(0, 6);
  const rows: Row[] = shown.map((d, i) => {
    const soon = inWords(d.time, o.now);
    const rail = RAIL.test(d.mode);
    return {
      mark: { text: badge(d.line), ...(i === 0 ? { tone: "acc" as const } : {}) },
      title: d.headsign || rideTitle(d.mode, d.line, undefined),
      detail:
        [d.track ? `Platform ${d.track}` : "", rail ? "" : rideTitle(d.mode, d.line, undefined)]
          .filter(Boolean)
          .join(" · ") ||
        operator(d.agency) ||
        "",
      ...(d.cancelled ? { tags: [{ text: "Cancelled", tone: "acc" as const }] } : {}),
      value: clockAt(d.time, o.tz),
      ...(d.delayMin && d.delayMin > 0 && !d.cancelled ? { valueDelay: `+${d.delayMin}` } : {}),
      ...(soon ? { valueNote: soon } : {}),
    };
  });
  const live = shown.filter((d) => d.live);
  const who = [...new Set(live.map((d) => operator(d.agency)).filter(Boolean))].slice(0, 2);
  const modes = modesText(shown.map((d) => d.mode));
  return {
    title: o.stop,
    meta: [modes, live.length ? (who.length ? `live from ${who.join(" and ")}` : "live") : "timetable"]
      .filter(Boolean)
      .join(" · "),
    ...(live.length ? { tag: { text: "Live" } } : {}),
    parts: rows.length
      ? [{ kind: "rows", rows }]
      : [{ kind: "text", muted: true, text: "Nothing leaves from here soon." }],
    buttons: [
      { label: "Plan a journey", ask: `Plan a journey from ${o.stop}.` },
      o.saved
        ? { label: "Open Transport", main: true, href: "/c/transport" }
        : { label: "Save this stop", main: true, ask: `Save ${o.stop} as one of my stops.` },
    ],
  };
}
