// Your routes: each to follow at a tap, what goes on along them when asked, and the windows to change one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { Checked, RouteNotice } from "../../data";
import type { SavedRoute } from "../../store";
import { clockAt, shortName } from "../../words";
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
  const [first, ...rest] = [...(said ? [] : [`To ${end}`]), ...(leaves ? [`leave at ${leaves}`] : [])];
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
    return area("Your routes", {
      part: "blank",
      icon: "route",
      title: "No routes yet",
      note: "Keep a trip you make often, such as home to work.",
      children: goes("Add a route", "#route-new"),
    });
  return area("Your routes", routes.map(routeRow), {
    part: "icon-button",
    icon: "plus",
    label: "Add a route",
    href: "#route-new",
  });
}

const dayOf = (iso: string, tz: string | undefined, now: Date) => {
  const say = (d: Date, how: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-GB", { ...how, ...(tz ? { timeZone: tz } : {}) });
  const at = new Date(iso);
  const full: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  return say(at, full) === say(now, full) ? "Today" : say(at, full);
};

const when = (n: RouteNotice, now: Date) => {
  if (!n.from && !n.to) return undefined;
  if (n.from && n.to && dayOf(n.from, n.tz, now) === dayOf(n.to, n.tz, now)) {
    const [from, to] = [clockAt(n.from, n.tz), clockAt(n.to, n.tz)];
    // An operator's day goes from the first train to the last.
    const whole = from <= "06:00" && to >= "23:00";
    return `${dayOf(n.from, n.tz, now)}, ${whole ? "all day" : `${from} to ${to}`}`;
  }
  const at = (iso: string) => `${dayOf(iso, n.tz, now)}, ${clockAt(iso, n.tz)}`;
  if (n.from && n.to) return `${at(n.from)} to ${at(n.to)}`;
  return n.from ? `From ${at(n.from)}` : `Until ${at(n.to as string)}`;
};

/** Disruptions as they were when the Person asked for them (behind More), and a window for each notice. */
export function disruptionWindows(checked: Checked | null, now: Date, tz: string | undefined): DrawnWindow[] {
  if (!checked) return [];
  const { asked, notices, trouble, late } = checked;
  const longer = (name: string) => (late[name] ? { note: `Takes ${late[name]} min longer` } : {});
  const wrong = notices.length + trouble.length > 0;
  const clear: Piece = { part: "tag", tone: "good", children: "All clear" };
  return [
    sheet(
      "disruptions",
      "Disruptions",
      list([
        line("Your routes", {
          icon: wrong ? "triangle-alert" : "check",
          tone: wrong ? "now" : "good",
          note: `Checked at ${clockAt(new Date(asked).toISOString(), tz)}`,
          ...(wrong ? {} : { end: clear }),
        }),
        ...trouble.map(({ route, title }) =>
          line(title, { icon: "info", note: route, end: sends("See", does("go", { route })) }),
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
              line(`Your route ${name}`, {
                icon: routeIcon(name),
                ...longer(name),
                end: sends("See", does("go", { route: name })),
              }),
            ),
          ]),
        ],
        { back: { href: "#disruptions", label: "Back to Disruptions" } },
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
    id === "route-new" ? "Add a route" : (name ?? "A route"),
    [
      own("end-fields", { from: end(from), to: end(to), list: "stops" }),
      {
        part: "field",
        label: "Name",
        name: "name",
        value: name ?? "",
        placeholder: "Work",
        required: true,
        maxlength: 60,
      },
      list(
        line("Leave usually", {
          end: {
            part: "select",
            label: "Leave usually",
            name: "leaves",
            small: true,
            options: [{ value: "", label: "Any time" }, ...times.map((t) => ({ value: t, label: t }))],
            on: leaves,
          },
        }),
      ),
      ...(id !== "route-new" && name
        ? [list(line("The journey now", { icon: "route", send: does("route-open", { route: name }) }))]
        : []),
    ],
    {
      form: does("route-save", id === "route-new" ? {} : { was: name ?? "" }),
      foot: [
        id === "route-new"
          ? closes()
          : sends("Remove", does("route-remove", { name: name ?? "" }), { kind: "delete" }),
        saves("Save"),
      ],
      ...(back ? { back } : {}),
    },
  );
}

/** Every kept route, and a window for each. */
export const routeWindows = (routes: SavedRoute[]): DrawnWindow[] => [
  sheet(
    "routes",
    "Your routes",
    routes.length
      ? list(
          routes.map((r, i) =>
            line(r.name, { icon: routeIcon(r.name), note: shortName(r.to.name), href: `#route-${i}` }),
          ),
        )
      : { part: "note", children: "Keep a trip you make often, such as home to work." },
    { ...FROM_MORE, foot: goes("Add a route", "#route-new", { icon: "plus" }) },
  ),
  ...routes.map((r, i) => routeWindow(`route-${i}`, r, { href: "#routes", label: "Back to your routes" })),
];
