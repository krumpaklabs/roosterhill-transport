// The Transport page's other windows: a departure's run, the country, and adding a stop or a route.
import type { PageWindow, Row, TimelineItem } from "@roosterhill/connector";
import { COUNTRIES } from "../countries";
import type { PageData, Soon } from "../data";
import type { Journey } from "../journeys/legs";
import { badge, lineColour, MODE_WORD, rideTitle } from "../stations/lines";
import { button, clockAt, inMinutes, shortName, stopDetail } from "../words";

export const done = button("Done", { look: "pri", href: "#close" });

/** A vehicle's run: every stop of it, and the place of the Person's (-1 when it isn't known or not on it). */
function runOf(trip: Journey | undefined, stop: string) {
  const leg = trip?.legs.find((l) => l.mode !== "WALK");
  const all = leg ? [leg.from, ...leg.stops, leg.to] : [];
  const mine = all.findIndex(
    (p) => p.name === stop || p.name.endsWith(`, ${stop}`) || stop.endsWith(`, ${p.name}`),
  );
  return { all, mine };
}

/** One departure: when it and the next two leave, and the stops around the Person's, with where it is now. */
export function departureWindow(s: Soon, i: number, now: Date): PageWindow {
  const dep = s.first;
  const line = lineColour(dep.mode, dep.color, dep.textColor, dep.line);
  const title = rideTitle(dep.mode, dep.line, dep.headsign);
  const later = s.later.map((d) => inMinutes(d.time, now, s.tz));
  const when = inMinutes(dep.time, now, s.tz);
  // "7 min · then 19 and 31 min": the unit once at the end.
  const joined = later.map((t, k) => (k < later.length - 1 ? t.replace(/ min$/, "") : t)).join(" and ");
  const head = { line, label: badge(dep.line), text: later.length ? `${when} · then ${joined}` : when };
  const controls = [
    button("Remove", { danger: true, form: { action: "remove-stop", fields: { id: s.stop.id } } }),
    done,
  ];
  const stop = dep.stop ?? s.stop.name;
  const run = runOf(s.trip, stop);
  // Without its whole run (it leaves later on): the Person's stop and the next few.
  const { all, mine } =
    run.mine === -1 ? { all: [{ name: stop, time: dep.time }, ...(dep.onward ?? [])], mine: 0 } : run;
  // The vehicle is at the last stop whose time has passed, if it has left its first stop at all.
  let here = -1;
  all.forEach((p, k) => {
    if (Date.parse(p.time) <= now.getTime()) here = k;
  });
  // From two stops before the vehicle (or the Person's stop) to the one after the Person's.
  const from = Math.max(0, Math.min(here === -1 ? mine : here, mine) - 2);
  const to = run.mine === -1 ? all.length - 1 : Math.min(all.length - 1, mine + 1);
  const items: TimelineItem[] = all.slice(from, to + 1).map((p, n) => {
    const k = from + n;
    const isMine = k === mine;
    const isHere = k === here && !isMine;
    return {
      kind: "stop",
      time: clockAt(p.time, s.tz),
      name: shortName(p.name, s.stop.name),
      ...(k > from ? { up: line } : {}),
      ...(k < to ? { down: line } : {}),
      ...(isHere ? { here: true, detail: `${MODE_WORD[dep.mode] ?? "Train"} is here now` } : {}),
      ...(isMine ? { tag: { text: "Your stop", tone: "acc" as const } } : {}),
      ...(!isMine && !isHere ? { small: true } : {}),
      ...(k > mine ? { ahead: true } : {}),
    };
  });
  return { id: `dep-${i}`, title, parts: [{ kind: "timeline", label: title, head, items }], controls };
}

export function countryWindow(current: string | null, recent: string[]): PageWindow {
  const item = (code: string) => ({
    value: code,
    label: COUNTRIES[code] ?? code,
    ...(code === current ? { on: true } : {}),
  });
  const all = Object.keys(COUNTRIES).sort((a, b) => (COUNTRIES[a] ?? a).localeCompare(COUNTRIES[b] ?? b));
  const known = recent.filter((c) => c in COUNTRIES);
  return {
    id: "country",
    title: "Country",
    parts: [
      {
        kind: "pick",
        label: "Country",
        action: "country",
        name: "country",
        search: "Search countries",
        groups: [
          ...(known.length ? [{ label: "Recent", items: known.map(item) }] : []),
          { label: "All countries", items: all.map(item) },
        ],
      },
    ],
    controls: [button("Close", { look: "ghost", href: "#close" })],
  };
}

export function addStopWindow(d: PageData): PageWindow {
  const kept = new Set(d.stops.map((s) => s.id));
  const found = d.found?.stops ?? [];
  const fresh = found.filter((s) => !kept.has(s.id));
  return {
    id: "add-stop",
    title: "Add a stop",
    parts: [
      {
        kind: "form",
        action: "find-stop",
        submit: "Search",
        fields: [
          {
            name: "q",
            label: "Stop",
            value: d.found?.q ?? "",
            placeholder: "Stop or station",
            suggest: "stops",
            required: true,
          },
        ],
      },
      ...(d.found && found.length === 0
        ? [{ kind: "text" as const, text: "No stops found by that name.", muted: true }]
        : []),
      // Everything found is kept already: nothing to tick, only what it found.
      ...(found.length && !fresh.length
        ? [
            {
              kind: "rows" as const,
              rows: found.map((s): Row => {
                const detail = stopDetail(s);
                return { title: shortName(s.name), ...(detail ? { detail } : {}), value: "Added" };
              }),
            },
          ]
        : []),
    ],
    ...(fresh.length
      ? {
          form: {
            action: "add-stops",
            submit: fresh.length > 1 ? "Add stops" : "Add",
            cancel: "Cancel",
            fields: [
              {
                name: "ids",
                label: "Stops found",
                kind: "checks" as const,
                quiet: true,
                // Ticked already: the one picked from the suggestions, or the only new one, so one stop is one click.
                values: fresh.some((s) => s.id === d.found?.picked)
                  ? [d.found?.picked as string]
                  : fresh.length === 1 && fresh[0]
                    ? [fresh[0].id]
                    : [],
                options: found.map((s) => {
                  const detail = stopDetail(s);
                  return {
                    value: s.id,
                    label: shortName(s.name),
                    ...(detail ? { detail } : {}),
                    ...(kept.has(s.id) ? { done: "Added" } : {}),
                  };
                }),
              },
            ],
          },
        }
      : {}),
    below: d.stops.length
      ? [
          { kind: "text", text: "Your stops", label: true },
          {
            kind: "rows",
            rows: d.stops.map(
              (s): Row => ({
                title: shortName(s.name),
                button: button("Remove", {
                  look: "ghost",
                  form: { action: "remove-stop", fields: { id: s.id, back: "add-stop" } },
                }),
              }),
            ),
          },
        ]
      : [],
    ...(fresh.length ? {} : { controls: [done] }),
  };
}

export function addRouteWindow(): PageWindow {
  return {
    id: "add-route",
    title: "Add a route",
    form: {
      action: "save-route",
      submit: "Keep",
      fields: [
        { name: "name", label: "Name", placeholder: "Home to work", required: true },
        { name: "from", label: "From", placeholder: "Stop or station", suggest: "stops", required: true },
        { name: "to", label: "To", placeholder: "Stop or station", suggest: "stops", required: true },
      ],
    },
  };
}
