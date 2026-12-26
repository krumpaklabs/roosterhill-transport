// Your routes: each to follow at a tap, what goes on along them when asked, and the windows to change one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import { datesIn } from "@roosterhill/connector/words";
import type { Checked, RouteNotice } from "../../data";
import type { SavedRoute } from "../../store";
import { say } from "../../words/words";
import { clockAt, shortName } from "../../words/written";
import {
  area,
  closes,
  does,
  FROM_MORE,
  goes,
  line,
  list,
  own,
  routeIcon,
  saves,
  sends,
  sheet,
} from "../bits";

/** "To Utrecht Centraal, leave at 08:40": what the route's own name doesn't say yet. */
function routeNote({ name, to, leaves }: SavedRoute) {
  const end = shortName(to.name);
  const said = name.toLowerCase().includes(end.toLowerCase());
  const [first, ...rest] = [
    ...(said ? [] : [say("To {end}", { end })]),
    ...(leaves ? [say("leave at {clock}", { clock: leaves })] : []),
  ];
  return first && [first[0]?.toUpperCase() + first.slice(1), ...rest].join(", ");
}

/** Its times are looked up at a tap: Follow, or the journey now in its window (`i`, as in routeWindows). */
function routeRow(route: SavedRoute, i: number): Piece {
  const note = routeNote(route);
  return own("route", {
    name: route.name,
    ...(note ? { note } : {}),
    open: `#route-${i}`,
    follow: does("route-follow", { route: route.name }),
    main: i === 0,
  });
}

export function routesArea(routes: SavedRoute[]): Piece {
  if (!routes.length)
    return area(say("Your routes"), {
      part: "blank",
      icon: "route",
      title: say("No routes yet"),
      note: say("Keep a trip you make often, such as home to work."),
      children: goes(say("Add a route"), "#route-new"),
    });
  return area(say("Your routes"), routes.map(routeRow), {
    part: "icon-button",
    icon: "plus",
    label: say("Add a route"),
    href: "#route-new",
  });
}

const dayOf = (iso: string, tz: string | undefined, now: Date) => {
  const days = datesIn({ day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) });
  const on = days.format(new Date(iso));
  return on === days.format(now) ? say("Today") : on;
};

const when = (n: RouteNotice, now: Date) => {
  if (!n.from && !n.to) return undefined;
  if (n.from && n.to && dayOf(n.from, n.tz, now) === dayOf(n.to, n.tz, now)) {
    const [from, to] = [clockAt(n.from, n.tz), clockAt(n.to, n.tz)];
    // An operator's day goes from the first train to the last.
    const whole = from <= "06:00" && to >= "23:00";
    return `${dayOf(n.from, n.tz, now)}, ${whole ? say("all day") : say("{from} to {to}|times", { from, to })}`;
  }
  const at = (iso: string) => `${dayOf(iso, n.tz, now)}, ${clockAt(iso, n.tz)}`;
  if (n.from && n.to) return say("{from} to {to}|times", { from: at(n.from), to: at(n.to) });
  return n.from
    ? say("From {day}|time", { day: at(n.from) })
    : say("Until {day}", { day: at(n.to as string) });
};

/** Disruptions as they were when the Person asked for them (behind More), and a window for each notice. */
export function disruptionWindows(checked: Checked | null, now: Date, tz: string | undefined): DrawnWindow[] {
  if (!checked) return [];
  const { asked, notices, trouble, late } = checked;
  const longer = (name: string) =>
    late[name] ? { note: say("Takes {n} min longer", { n: late[name] }) } : {};
  const wrong = notices.length + trouble.length > 0;
  const clear: Piece = { part: "tag", tone: "good", children: say("All clear") };
  return [
    sheet(
      "disruptions",
      say("Disruptions"),
      list([
        line(say("Your routes"), {
          icon: wrong ? "triangle-alert" : "check",
          tone: wrong ? "now" : "good",
          note: say("Checked at {clock}", { clock: clockAt(new Date(asked).toISOString(), tz) }),
          ...(wrong ? {} : { end: clear }),
        }),
        ...trouble.map(({ route, title }) =>
          line(title, { icon: "info", note: route, end: sends(say("See"), does("go", { route })) }),
        ),
        ...notices.map((n, i) =>
          line(n.title, { icon: "info", note: when(n, now) ?? n.routes.join(", "), href: `#notice-${i}` }),
        ),
      ]),
      FROM_MORE,
    ),
    ...notices.map((n, i) =>
      sheet(
        `notice-${i}`,
        n.title,
        [
          ...(n.text && n.text !== n.title ? [{ part: "note" as const, children: n.text }] : []),
          list([
            ...(when(n, now) ? [line(when(n, now) as string, { icon: "calendar" })] : []),
            ...n.routes.map((name) =>
              line(say("Your route {name}", { name }), {
                icon: routeIcon(name),
                ...longer(name),
                end: sends(say("See"), does("go", { route: name })),
              }),
            ),
          ]),
        ],
        { back: { href: "#disruptions", label: say("Back to Disruptions") } },
      ),
    ),
  ];
}

const HALF_HOURS = Array.from(
  { length: 48 },
  (_, i) => `${String(i >> 1).padStart(2, "0")}:${i % 2 ? "30" : "00"}`,
);

/** A route to change, or a new one with the ends the page has now. */
export function routeWindow(
  id: string,
  route: Partial<SavedRoute>,
  back?: { href: string; label: string },
): DrawnWindow {
  const { name, from, to, leaves = "" } = route;
  const end = (e: SavedRoute["from"] | undefined) => (e ? { value: shortName(e.name), id: e.place } : {});
  const times = leaves && !HALF_HOURS.includes(leaves) ? [leaves, ...HALF_HOURS] : HALF_HOURS;
  return sheet(
    id,
    id === "route-new" ? say("Add a route") : (name ?? say("A route")),
    [
      own("end-fields", { from: end(from), to: end(to), list: "stops" }),
      {
        part: "field",
        label: say("Name"),
        name: "name",
        value: name ?? "",
        placeholder: say("Work"),
        required: true,
        maxlength: 60,
      },
      list(
        line(say("Leave usually"), {
          end: {
            part: "select",
            label: say("Leave usually"),
            name: "leaves",
            small: true,
            options: [{ value: "", label: say("Any time") }, ...times.map((t) => ({ value: t, label: t }))],
            on: leaves,
          },
        }),
      ),
      ...(id !== "route-new" && name
        ? [list(line(say("The journey now"), { icon: "route", send: does("route-open", { route: name }) }))]
        : []),
    ],
    {
      form: does("route-save", id === "route-new" ? {} : { was: name ?? "" }),
      foot: [
        id === "route-new"
          ? closes()
          : sends(say("Remove"), does("route-remove", { name: name ?? "" }), { kind: "delete" }),
        saves(say("Save")),
      ],
      ...(back ? { back } : {}),
    },
  );
}

/** Every kept route, and a window for each. */
export const routeWindows = (routes: SavedRoute[]): DrawnWindow[] => [
  sheet(
    "routes",
    say("Your routes"),
    routes.length
      ? list(
          routes.map((r, i) =>
            line(r.name, { icon: routeIcon(r.name), note: shortName(r.to.name), href: `#route-${i}` }),
          ),
        )
      : { part: "note", children: say("Keep a trip you make often, such as home to work.") },
    { ...FROM_MORE, foot: goes(say("Add a route"), "#route-new", { icon: "plus" }) },
  ),
  ...routes.map((r, i) =>
    routeWindow(`route-${i}`, r, { href: "#routes", label: say("Back to your routes") }),
  ),
];
