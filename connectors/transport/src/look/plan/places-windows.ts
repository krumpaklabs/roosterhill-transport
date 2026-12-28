// From, To, when and how, the country, and what to be told on the way.
import type { DrawnWindow, Inside, Piece } from "@roosterhill/connector";
import { language, localeOf } from "@roosterhill/connector/words";
import { COUNTRIES, countrySaid } from "../../countries";
import type { End, TravelKind } from "../../data";
import { AHEAD, type Kind } from "../../follow/notices";
import { many, say } from "../../words/words";
import { endAt, shortName } from "../../words/written";
import { does, done, here, line, list, long, own, placeIcon, saves, sheet, spotIn } from "../bits";
import type { Kept } from "../read";
import { fromHere } from "../saved/destinations-area";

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
  const used = k.used.filter((u) => !k.destinations.some((d) => d.to.place === u.place));
  const rows: Inside = [
    own("here", { label: here() }),
    ...k.destinations.map((d) =>
      line(d.name, {
        icon: placeIcon(d.name),
        ...(shortName(d.to.name) === d.name ? {} : { note: shortName(d.to.name) }),
        send: pick(endAt(d)),
      }),
    ),
    ...(used.length ? [{ part: "heading" as const, text: say("Last used") }] : []),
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
    end === "from" ? say("From") : say("To"),
    [
      ...["place", "name", "at", "detail"].map((name): Piece => ({ part: "hidden", name, value: "" })),
      {
        part: "suggest",
        label: say("Stop, station or address"),
        name: "q",
        list: "places",
        answers: true,
        none: say("No stop found. Try fewer letters, or pick it on the map."),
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

/** When to go: now, or a day and a time to leave at or be there by. `main`: on the page itself, where From may still be where the Person is. */
export function whenWindow(k: Kept, today: string, main = false): DrawnWindow {
  const { when, day, time, to } = main ? k.open : k.draft;
  return sheet(
    "when",
    say("When"),
    [
      {
        part: "choice",
        label: say("When"),
        name: "when",
        wide: true,
        options: [
          { value: "0", label: say("Now") },
          { value: "leave", label: say("Leave at") },
          { value: "arrive", label: say("Arrive by") },
        ],
        on: when === "arrive" ? "arrive" : when === "leave" || !k.plan ? "leave" : when,
      },
      own("moment", { day: day && day >= today ? day : today, today, ...(time ? { time } : {}) }),
    ],
    {
      form: does("when", main ? { main: "1", ...(to ? fromHere(k) : {}) } : {}),
      foot: saves(say("Show the ways")),
    },
  );
}

const travels = (): [TravelKind, string, string][] => [
  ["train", say("Train"), "train"],
  ["metro", say("Metro and tram"), "metro"],
  ["bus", say("Bus"), "bus"],
  ["ferry", say("Ferry"), "ship"],
];
const CHANGE = [
  {
    value: "0",
    get label() {
      return say("Normal");
    },
  },
  {
    value: "3",
    get label() {
      return say("3 min more");
    },
  },
  {
    value: "8",
    get label() {
      return say("8 min more");
    },
  },
];

/** What More says of it: "Walk up to 15 min, at most 2 changes". */
export const travelSays = ({ travel: t }: Kept) =>
  say("Walk up to {n} min, {changes}", {
    n: t.walk,
    changes:
      t.changes === 0 ? say("no changes") : many(t.changes, "at most {n} change", "at most {n} changes"),
  });

export function howWindow(k: Kept, again = false): DrawnWindow {
  const t = k.travel;
  return sheet(
    "how",
    say("How you travel"),
    [
      list(
        travels().map(([kind, label, icon]) =>
          line(label, {
            icon,
            end: { part: "switch", on: !t.off.includes(kind), label, name: `take-${kind}` },
          }),
        ),
      ),
      list([
        line(say("Walk at most"), {
          end: {
            part: "amount",
            label: say("Walking"),
            name: "walk",
            value: t.walk,
            step: 5,
            min: 5,
            unit: "min",
          },
        }),
        line(say("Changes at most"), {
          end: { part: "amount", label: say("Changes"), name: "changes", value: t.changes, step: 1, min: 0 },
        }),
        line(say("Time to change"), {
          end: {
            part: "select",
            label: say("Time to change"),
            name: "extra",
            small: true,
            options: CHANGE,
            on: String(t.extra),
          },
        }),
        line(say("Only step-free"), {
          end: { part: "switch", on: t.stepFree, label: say("Only step-free"), name: "stepFree" },
        }),
      ]),
    ],
    // Beside a journey its button plans it again, once.
    again
      ? { form: does("travel", { again: "1" }), foot: saves(say("Show the ways")) }
      : { form: does("travel"), live: true, foot: done() },
  );
}

export function countryWindow(k: Kept): DrawnWindow {
  const of = (code: string) => ({ value: code, label: countrySaid(code) });
  const recent = k.recent.filter((c) => c in COUNTRIES);
  const all = Object.keys(COUNTRIES)
    .filter((c) => !recent.includes(c))
    .sort((a, b) => countrySaid(a).localeCompare(countrySaid(b), localeOf(language())));
  return sheet(
    "country",
    say("Country"),
    [
      own("countries", {
        send: does("country"),
        name: "country",
        find: say("Search countries"),
        groups: [
          ...(recent.length
            ? [
                {
                  title: say("Recent"),
                  rows: recent.map((code) => ({
                    ...of(code),
                    icon: "flag",
                    ...(code in k.live ? { note: k.live[code] ? say("Live") : say("Timetable") } : {}),
                    on: code === k.country,
                  })),
                },
              ]
            : []),
          { title: say("All countries"), rows: all.map((code) => ({ ...of(code), on: code === k.country })) },
        ],
      }),
      list(
        line(say("Change by itself when I travel"), {
          end: {
            part: "switch",
            on: k.auto,
            label: say("Change by itself"),
            send: does("country-auto", { on: k.auto ? "" : "1" }),
          },
        }),
      ),
    ],
    { note: many(Object.keys(COUNTRIES).length, "{n} country", "{n} countries"), foot: done() },
  );
}

/** The six kinds of notification, each with its own switch (I35). */
const tells = (): [Kind, string, string][] => [
  ["soon", say("Before it leaves"), "clock"],
  ["off", say("Get off at the next stop"), "map-pin"],
  ["change", say("The next two when I change"), "arrow-left-right"],
  ["late", say("Late or early"), "timer"],
  ["track", say("Another track"), "move-to"],
  ["cancelled", say("Cancelled"), "x"],
];

/** How long before a ride leaves to be told. */
const aheadPick = (ahead: number): Piece => ({
  part: "select",
  small: true,
  label: say("How long before"),
  name: "ahead",
  options: AHEAD.map((m) => ({ value: String(m), label: long(m) })),
  on: String(ahead),
  send: does("tell-ahead"),
});

/** `quiet`: the kinds the Person doesn't want. */
export const tellWindow = ({ quiet, ahead }: Pick<Kept, "quiet" | "ahead">): DrawnWindow =>
  sheet(
    "tell",
    say("A journey you follow"),
    list(
      tells().map(([kind, label, icon]) => {
        const on = !quiet.includes(kind);
        const turns: Piece = { part: "switch", on, label, send: does("tell", { kind, on: on ? "" : "1" }) };
        return line(label, { icon, end: kind === "soon" && on ? [aheadPick(ahead), turns] : turns });
      }),
    ),
    { note: say("Only while you follow it"), foot: done() },
  );
