// The windows of a kept stop: all that leaves from it, another time, its name, what to show, and adding one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { PageData, StopBoard } from "../../data";
import { MAX_STOPS } from "../../load";
import type { Departure, Leaves } from "../../services/transitous";
import { KINDS, kindOf } from "../../stations/lines";
import { clockAt, shortName, stopDetail } from "../../words";
import {
  closes,
  DONE,
  dayIn,
  does,
  FROM_MORE,
  goes,
  iconOf,
  line,
  list,
  own,
  saves,
  sends,
  sheet,
} from "../bits";
import type { Kept } from "../read";
import { departureRow } from "./stops-area";

const LONG = 14;

/** Everything that leaves, a tab per kind, each vehicle on its own line. */
function board(
  stop: { id: string; tz?: string | undefined; first?: string | undefined },
  all: Departure[],
  now: Date,
): Piece {
  const kinds = KINDS.filter((k) => all.some((d) => kindOf(d.mode) === k));
  const order = stop.first ? [stop.first, ...kinds.filter((k) => k !== stop.first)] : kinds;
  const shown = order.filter((k) => kinds.includes(k));
  if (!shown.length) return { part: "note", children: "Nothing leaves here in that hour." };
  return own("station", {
    id: `all-${stop.id}`,
    list: true,
    kinds: shown.map((label) => ({
      label,
      ways: [
        {
          rows: all
            .filter((d) => kindOf(d.mode) === label)
            .slice(0, LONG)
            .map((d) => departureRow(d, stop, now)),
        },
      ],
    })),
  });
}

/** Where Later goes on: after the last one shown of the first kind that is cut short, else after the last of all. */
function laterThan(all: Departure[]) {
  const last = KINDS.flatMap((k) => {
    const mine = all.filter((d) => kindOf(d.mode) === k);
    return mine.length > LONG ? [Date.parse(mine[LONG - 1]?.time ?? "")] : [];
  });
  const from = last.length ? Math.min(...last) : Date.parse(all.at(-1)?.time ?? "");
  // A minute on, so the last one isn't the first again.
  return Number.isNaN(from) ? undefined : new Date(from + 60_000).toISOString();
}
const live = (all: Departure[]) => (all.some((d) => d.live) ? "Live" : "From the timetable");

function boardWindow(
  id: string,
  stop: { id: string; name: string; tz?: string | undefined; first?: string | undefined },
  all: Departure[],
  now: Date,
  time: string,
  extra: Partial<DrawnWindow> = {},
): DrawnWindow {
  const from = laterThan(all);
  return sheet(id, shortName(stop.name), board(stop, all, now), {
    note: live(all),
    foot: [
      goes("Another time", time, { icon: "clock" }),
      ...(from ? [sends("Later", does("board", { id: stop.id, name: stop.name, from }))] : []),
    ],
    ...extra,
  });
}

const timeWindow = (
  id: string,
  stop: { id: string; name: string },
  today: string,
  back: string,
): DrawnWindow =>
  sheet(id, "Another time", [own("moment", { day: today, today, required: true })], {
    note: shortName(stop.name),
    back: { href: back, label: "Back" },
    form: does("board", { id: stop.id, name: stop.name }),
    foot: saves("Show what leaves"),
  });

/** The windows of every kept stop, by its place on the page. */
export function keptStopWindows(k: Kept, boards: StopBoard[], now: Date): DrawnWindow[] {
  const each = boards.flatMap((b, i): DrawnWindow[] => {
    const { stop, departures: all, tz } = b;
    const of = { id: stop.id, name: stop.name, tz, first: stop.show?.first };
    return [
      boardWindow(
        `all-${i}`,
        of,
        all,
        now,
        `#time-${i}`,
        boards.length > 1 ? { back: { href: "#leaves", label: "Back to your stops" } } : {},
      ),
      timeWindow(`time-${i}`, stop, dayIn(now, tz), `#all-${i}`),
    ];
  });
  const mine = k.stops.flatMap((stop, i): DrawnWindow[] => {
    const b = boards.find((x) => x.stop.id === stop.id);
    return [
      moreOf(k, i),
      sheet(
        `name-${i}`,
        "Name",
        {
          part: "field",
          label: "Name",
          name: "name",
          value: shortName(stop.name),
          required: true,
          maxlength: 60,
        },
        {
          back: { href: `#stop-${i}`, label: "Back" },
          form: does("stop-name", { id: stop.id }),
          foot: saves("Save"),
        },
      ),
      showWindow(k, i, b),
    ];
  });
  const pick = sheet(
    "leaves",
    "All departures",
    list(
      boards.map(({ stop, departures }, i) =>
        line(shortName(stop.name), {
          icon: iconOf(departures[0]?.mode ?? ""),
          note: [...new Set(departures.map((d) => kindOf(d.mode)))].join(", ") || "Nothing soon",
          href: `#all-${i}`,
        }),
      ),
    ),
  );
  return [...(boards.length > 1 ? [pick] : []), ...each, ...mine];
}

/** The icon of a stop: More for it. */
function moreOf(k: Kept, i: number): DrawnWindow {
  const stop = k.stops[i] as Kept["stops"][number];
  const name = shortName(stop.name);
  const first = stop.show?.first;
  return sheet(
    `stop-${i}`,
    name,
    list([
      line("What to show", {
        icon: "list-filter",
        note: [first ? `${first} first` : "Everything", "4 rows"].join(", "),
        href: `#show-${i}`,
      }),
      line("Name", { icon: "pencil", note: name, href: `#name-${i}` }),
      ...(i ? [line("Move up", { icon: "arrow-up", send: does("stop-up", { id: stop.id }) })] : []),
      line("Remove", { icon: "trash-2", tone: "bad", send: does("stop-remove", { id: stop.id }) }),
    ]),
  );
}

/** Which kinds and which ways of a stop show on the page. */
function showWindow(k: Kept, i: number, b: StopBoard | undefined): DrawnWindow {
  const stop = k.stops[i] as Kept["stops"][number];
  const all = b?.departures ?? [];
  const { off = [], first, to = [] } = stop.show ?? {};
  // What isn't leaving now but was set stays, so saving never undoes it.
  const kinds = KINDS.filter((x) => off.includes(x) || x === first || all.some((d) => kindOf(d.mode) === x));
  const lines = (kind: string) =>
    [...new Set(all.filter((d) => kindOf(d.mode) === kind && /^\d/.test(d.line)).map((d) => d.line))]
      .sort((a, c) => a.localeCompare(c, "en", { numeric: true }))
      .join(", ");
  const ways = [...new Set([...to, ...all.map((d) => d.headsign).filter(Boolean)])];
  return sheet(
    `show-${i}`,
    "What to show",
    [
      list(
        kinds.map((kind) =>
          line(kind, {
            icon: kind === "Train" ? "train" : iconOf(kind.toUpperCase()),
            ...(lines(kind) ? { note: lines(kind) } : {}),
            end: { part: "switch", on: !off.includes(kind), label: kind, name: `kind-${kind}` },
          }),
        ),
      ),
      ...(kinds.length > 1
        ? [
            list(
              line("Show first", {
                end: {
                  part: "select",
                  label: "Show first",
                  name: "first",
                  small: true,
                  options: kinds.map((x) => ({ value: x, label: x })),
                  on: first ?? (kinds[0] as string),
                },
              }),
            ),
          ]
        : []),
      ...(ways.length
        ? [
            list([
              { part: "heading", text: "To" },
              ...ways.map((way) =>
                line(shortName(way), {
                  end: {
                    part: "tick",
                    on: !to.length || to.includes(way),
                    label: way,
                    name: "to",
                    value: way,
                  },
                }),
              ),
            ]),
          ]
        : []),
      ...kinds.map((x): Piece => ({ part: "hidden", name: "kinds", value: x })),
      ...ways.map((x): Piece => ({ part: "hidden", name: "ways", value: x })),
    ],
    {
      note: shortName(stop.name),
      back: { href: `#stop-${i}`, label: "Back" },
      form: does("stop-show", { id: stop.id }),
      foot: saves("Save"),
    },
  );
}

/** A station tapped on the map or close by, or a kept one at another time. */
export function boardWindows(k: Kept, found: Leaves | undefined, now: Date): DrawnWindow[] {
  const b = k.board;
  if (!b) return [];
  const stop = { id: b.id, name: b.name, tz: found?.tz };
  const all = found?.departures ?? [];
  const today = dayIn(now, found?.tz);
  const kinds = KINDS.filter((x) => all.some((d) => kindOf(d.mode) === x));
  const next = all.filter((d) => !d.cancelled).slice(0, 2);
  const to = (end: "from" | "to") =>
    does("place", { end, place: b.id, name: shortName(b.name), at: b.at ? `${b.at.lat},${b.at.lon}` : "" });
  return [
    sheet(
      "station",
      shortName(b.name),
      [
        list(
          next.length
            ? next.map((d, i): Piece => {
                const row = departureRow(d, stop, now);
                return own("departures", {
                  rows: [{ ...row, to: i ? row.to : `Next: ${row.to}`, after: clockAt(d.time, stop.tz) }],
                });
              })
            : { part: "note", children: found ? "Nothing leaves here soon." : "No times right now." },
        ),
        ...(k.stops.some((s) => s.id === b.id) || k.stops.length >= MAX_STOPS || !b.at
          ? []
          : [
              sends(
                "Save this stop",
                does("stop-add", { id: b.id, name: b.name, at: `${b.at.lat},${b.at.lon}` }),
                { icon: "heart", wide: true },
              ),
            ]),
        goes("All departures", "#board", { wide: true }),
      ],
      {
        ...(kinds.length ? { note: kinds.join(", ").replace(/, (\w+)/g, (x) => x.toLowerCase()) } : {}),
        foot: [sends("From here", to("from")), sends("To here", to("to"), { kind: "main" })],
      },
    ),
    boardWindow(
      "board",
      stop,
      all,
      now,
      "#board-time",
      b.from ? { note: `From ${clockAt(b.from, stop.tz)}` } : {},
    ),
    timeWindow("board-time", stop, today, "#board"),
  ];
}

const near = (add: boolean) =>
  own(
    "near",
    add
      ? { list: "near", send: does("stop-add", { stay: "1" }), add }
      : { list: "near", send: does("board") },
  );

/** The stops the Person can walk to, behind More. */
export const nearWindow = () => sheet("near", "Close to you", near(false), FROM_MORE);

export function addStopWindow(k: Kept): DrawnWindow {
  if (k.stops.length >= MAX_STOPS)
    return sheet(
      "add-stop",
      "Add a stop",
      [
        { part: "status", icon: "info", children: "Four stops show here. Take one out to add another." },
        list(
          k.stops.map((s) =>
            line(shortName(s.name), {
              icon: "bus",
              end: {
                part: "icon-button",
                icon: "trash-2",
                label: `Remove ${shortName(s.name)}`,
                send: does("stop-remove", { id: s.id, back: "add-stop" }),
              },
            }),
          ),
        ),
      ],
      { foot: DONE },
    );
  const found = k.found?.stops ?? [];
  const row = (
    s: PageData["stops"][number] & { area?: string | undefined; modes?: string[] | undefined },
  ) => {
    const mine = k.stops.some((x) => x.id === s.id);
    const note = mine ? "Your stop already" : stopDetail(s)?.replace(" · ", ", ");
    const name = shortName(s.name);
    return line(name, {
      icon: iconOf(s.modes?.[0] ?? ""),
      ...(note ? { note } : {}),
      end: mine
        ? { part: "tag", children: "Added" }
        : {
            part: "tick",
            on: s.id === found.find((f) => !k.stops.some((x) => x.id === f.id))?.id,
            label: name,
            name: "ids",
            value: s.id,
          },
    });
  };
  return sheet(
    "add-stop",
    "Add a stop",
    [
      {
        part: "search",
        label: "Stop or station",
        name: "q",
        value: k.found?.q ?? "",
        send: does("stop-find"),
      },
      ...(k.found
        ? [
            found.length
              ? list(found.map(row))
              : ({
                  part: "blank",
                  icon: "search",
                  title: "No stop found",
                  note: "Try fewer letters, or pick it on the map.",
                  children: goes("Pick on the map", "#close"),
                } as Piece),
          ]
        : []),
      { part: "heading", text: "Close to you" },
      near(true),
    ],
    {
      note: `Up to ${MAX_STOPS} stops show here`,
      form: does("stops-add"),
      foot: [closes(), own("add-ticked", { none: "Add", one: "Add 1 stop", many: "Add # stops" })],
    },
  );
}
