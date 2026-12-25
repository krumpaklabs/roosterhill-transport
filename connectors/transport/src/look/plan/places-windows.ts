// From, To, when and how, the country, and what to be told on the way.
import type { DrawnWindow, Inside, Piece } from "@roosterhill/connector";
import { COUNTRIES } from "../../countries";
import type { End, TravelKind } from "../../data";
import type { Kind } from "../../follow/notices";
import { shortName } from "../../words";
import { DONE, does, HERE, line, list, own, routeIcon, saves, sheet, spotIn } from "../bits";
import type { Kept } from "../read";

/** The ends of the kept routes: To first, by the route's name. */
function routeEnds(k: Kept): { title: string; icon: string; end: End }[] {
  const ends = k.routes.flatMap((r) => [
    { title: shortName(r.from.name), icon: routeIcon(r.from.name), end: r.from },
    { title: r.name, icon: routeIcon(r.name), end: r.to },
  ]);
  return ends.filter((e, i) => ends.findIndex((o) => o.end.place === e.end.place) === i).slice(0, 4);
}

function placeWindow(k: Kept, end: "from" | "to", again: boolean): DrawnWindow {
  const pick = (e: End) => {
    const at = e.at ?? spotIn(e.place);
    return does("place", {
      end,
      place: e.place,
      name: e.name,
      at: at ? `${at.lat},${at.lon}` : "",
      detail: e.detail ?? "",
      ...(again ? { again: "1" } : {}),
    });
  };
  const mine = routeEnds(k);
  const used = k.used.filter((u) => !mine.some((m) => m.end.place === u.place));
  const rows: Inside = [
    own("here", { label: HERE }),
    ...mine.map((m) =>
      line(m.title, {
        icon: m.icon === "route" ? "map-pin" : m.icon,
        ...(shortName(m.end.name) === m.title ? {} : { note: shortName(m.end.name) }),
        send: pick(m.end),
      }),
    ),
    ...(used.length ? [{ part: "heading" as const, text: "Last used" }] : []),
    ...used.map((u) =>
      line(shortName(u.name), {
        icon: spotIn(u.place) ? "map-pin" : "bus",
        ...(u.detail ? { note: u.detail } : {}),
        send: pick(u),
      }),
    ),
  ];
  return sheet(
    end,
    end === "from" ? "From" : "To",
    [
      ...["place", "name", "at", "detail"].map((name): Piece => ({ part: "hidden", name, value: "" })),
      {
        part: "suggest",
        label: "Stop, station or address",
        name: "q",
        list: "places",
        answers: true,
        none: "No stop found. Try fewer letters, or pick it on the map.",
      },
      list(rows),
    ],
    { form: does("place", { end, ...(again ? { again: "1" } : {}) }) },
  );
}

export const placeWindows = (k: Kept, again = false) => [
  placeWindow(k, "from", again),
  placeWindow(k, "to", again),
];

/** When to go: now, or a day and a time to leave at or be there by. */
export function whenWindow(k: Kept, today: string): DrawnWindow {
  const { when, day, time } = k.draft;
  return sheet(
    "when",
    "When",
    [
      {
        part: "choice",
        label: "When",
        name: "when",
        wide: true,
        options: [
          { value: "0", label: "Now" },
          { value: "leave", label: "Leave at" },
          { value: "arrive", label: "Arrive by" },
        ],
        on: when === "arrive" ? "arrive" : when === "leave" || !k.plan ? "leave" : when,
      },
      own("moment", { day: day && day >= today ? day : today, today, ...(time ? { time } : {}) }),
    ],
    { form: does("when"), foot: saves("Show the ways") },
  );
}

const TRAVELS: [TravelKind, string, string][] = [
  ["train", "Train", "train"],
  ["metro", "Metro and tram", "metro"],
  ["bus", "Bus", "bus"],
  ["ferry", "Ferry", "ship"],
];
const CHANGE = [
  { value: "0", label: "Normal" },
  { value: "3", label: "3 min more" },
  { value: "8", label: "8 min more" },
];

/** What More says of it: "Walk up to 15 min, at most 2 changes". */
export const travelSays = ({ travel: t }: Kept) =>
  `Walk up to ${t.walk} min, ${t.changes === 0 ? "no changes" : `at most ${t.changes} ${t.changes === 1 ? "change" : "changes"}`}`;

export function howWindow(k: Kept, again = false): DrawnWindow {
  const t = k.travel;
  return sheet(
    "how",
    "How you travel",
    [
      list(
        TRAVELS.map(([kind, label, icon]) =>
          line(label, {
            icon,
            end: { part: "switch", on: !t.off.includes(kind), label, name: `take-${kind}` },
          }),
        ),
      ),
      list([
        line("Walk at most", {
          end: {
            part: "amount",
            label: "Walking",
            name: "walk",
            value: t.walk,
            step: 5,
            min: 5,
            unit: "min",
          },
        }),
        line("Changes at most", {
          end: { part: "amount", label: "Changes", name: "changes", value: t.changes, step: 1, min: 0 },
        }),
        line("Time to change", {
          end: {
            part: "select",
            label: "Time to change",
            name: "extra",
            small: true,
            options: CHANGE,
            on: String(t.extra),
          },
        }),
        line("Only step-free", {
          end: { part: "switch", on: t.stepFree, label: "Only step-free", name: "stepFree" },
        }),
      ]),
    ],
    { form: does("travel", again ? { again: "1" } : {}), foot: saves("Done") },
  );
}

export function countryWindow(k: Kept): DrawnWindow {
  const of = (code: string) => ({ value: code, label: COUNTRIES[code] ?? code });
  const recent = k.recent.filter((c) => c in COUNTRIES);
  const all = Object.keys(COUNTRIES)
    .filter((c) => !recent.includes(c))
    .sort((a, b) => (COUNTRIES[a] ?? a).localeCompare(COUNTRIES[b] ?? b));
  return sheet(
    "country",
    "Country",
    [
      own("countries", {
        send: does("country"),
        name: "country",
        find: "Search countries",
        groups: [
          ...(recent.length
            ? [
                {
                  title: "Recent",
                  rows: recent.map((code) => ({
                    ...of(code),
                    icon: "flag",
                    ...(code in k.live ? { note: k.live[code] ? "Live" : "Timetable" } : {}),
                    on: code === k.country,
                  })),
                },
              ]
            : []),
          { title: "All countries", rows: all.map((code) => ({ ...of(code), on: code === k.country })) },
        ],
      }),
      list(
        line("Change by itself when I travel", {
          end: {
            part: "switch",
            on: k.auto,
            label: "Change by itself",
            send: does("country-auto", { on: k.auto ? "" : "1" }),
          },
        }),
      ),
    ],
    { note: `${Object.keys(COUNTRIES).length} countries`, foot: DONE },
  );
}

/** The six kinds of notification, each with its own switch (I35). */
const TELLS: [Kind, string, string][] = [
  ["soon", "Leaves in 5 minutes", "clock"],
  ["off", "Get off at the next stop", "map-pin"],
  ["change", "The next two when I change", "arrow-left-right"],
  ["late", "Late or early", "timer"],
  ["track", "Another track", "move-to"],
  ["cancelled", "Cancelled", "x"],
];

/** `quiet`: the kinds the Person doesn't want. In Settings the window has an id of its own. */
export const tellWindow = (quiet: Kind[], id = "tell"): DrawnWindow =>
  sheet(
    id,
    "A journey you follow",
    list(
      TELLS.map(([kind, label, icon]) => {
        const on = !quiet.includes(kind);
        return line(label, {
          icon,
          end: { part: "switch", on, label, send: does("tell", { kind, on: on ? "" : "1" }) },
        });
      }),
    ),
    { note: "Only while you follow it", foot: DONE },
  );
