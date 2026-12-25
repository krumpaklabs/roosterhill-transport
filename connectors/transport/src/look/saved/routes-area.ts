// Your routes: the journey to take now on each, what goes wrong on them, and the windows to change one.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { RouteNow } from "../../data";
import type { Journey } from "../../journeys/legs";
import type { SavedRoute } from "../../store";
import { clockAt, shortName } from "../../words";
import {
  area,
  clockOf,
  closes,
  does,
  FROM_MORE,
  goes,
  isWalk,
  line,
  list,
  long,
  markOf,
  nameOf,
  own,
  ridesOf,
  routeIcon,
  saves,
  sends,
  sheet,
} from "../bits";
import { lateBy, noticesOf, ridesIn, type Told, troubleOf } from "./trouble";

/** A tap opens its window (`i`, as in routeWindows), Follow the journey that shows. */
function routeRow({ route, journey: j }: RouteNow, i: number, down: boolean): Piece {
  const open = `#route-${i}`;
  if (!j)
    return own("route", {
      name: route.name,
      bar: [],
      marks: [],
      note: down ? "No times now" : "No journey found now",
      open,
    });
  const clock = clockOf(j);
  const gone = j.legs.some((l) => l.cancelled);
  const late = gone ? "Cancelled" : lateBy(j) ? `${lateBy(j)} min late` : undefined;
  return own("route", {
    name: route.name,
    from: clock(j.start),
    to: clock(j.end),
    length: long(j.minutes),
    ...(late ? { late } : {}),
    bar: j.legs.map((l) => ({
      minutes: Math.max(1, l.minutes),
      ...(isWalk(l) ? {} : { line: markOf(l).line }),
    })),
    marks: ridesOf(j).map(markOf),
    note: ridesIn(j),
    open,
    follow: does("route-follow", { route: route.name, start: j.start }),
    main: i === 0,
  });
}

export function routesArea(routes: RouteNow[], down = false): Piece {
  if (!routes.length)
    return area("Your routes", {
      part: "blank",
      icon: "route",
      title: "No routes yet",
      note: "Keep a trip you make often, such as home to work.",
      children: goes("Add a route", "#route-new"),
    });
  return area(
    "Your routes",
    routes.map((r, i) => routeRow(r, i, down)),
    { part: "icon-button", icon: "plus", label: "Add a route", href: "#route-new" },
  );
}

/** The kept routes in trouble: what goes wrong, what to take instead, and the button that opens it. */
export function troubles(routes: RouteNow[]) {
  return routes.flatMap((r) => {
    const t = troubleOf(r);
    if (!t || !r.journey) return [];
    const by = t.other && ridesOf(t.other)[0];
    const slower = t.other ? t.other.minutes - r.journey.minutes : 0;
    const name = by ? nameOf(by) : "";
    const note = !by
      ? "See what else goes there"
      : slower > 0
        ? `The ${name} is ${slower} min slower`
        : `The ${name} at ${clockOf(t.other as Journey)(by.from.time)} goes`;
    const take = by
      ? sends(
          `Take the ${name}`,
          does("route-open", { route: r.route.name, start: (t.other as Journey).start }),
          { kind: "main" },
        )
      : undefined;
    return [{ route: r.route.name, title: t.title, note, take }];
  });
}

/** At the top of the page while a kept route has trouble. */
export const troubleAreas = (routes: RouteNow[]): Piece[] =>
  troubles(routes).map(({ route, title, note, take }) =>
    area(route, [
      own("now", { icon: "triangle-alert", tone: "bad", title, note }),
      { part: "buttons", children: [...(take ? [take] : []), sends("All ways", does("go", { route }))] },
    ]),
  );

const dayOf = (iso: string, tz: string | undefined, now: Date) => {
  const say = (d: Date, how: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-GB", { ...how, ...(tz ? { timeZone: tz } : {}) });
  const at = new Date(iso);
  const full: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };
  return say(at, full) === say(now, full) ? "Today" : say(at, full);
};

const when = (n: Told, now: Date) => {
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

/** Disruptions, behind More, and a window for each notice. */
export function disruptionWindows(routes: RouteNow[], now: Date, tz: string | undefined): DrawnWindow[] {
  const notices = noticesOf(routes);
  const longer = (name: string) => {
    const j = routes.find((r) => r.route.name === name)?.journey;
    const late = j ? lateBy(j) : 0;
    return late > 0 ? { note: `Takes ${late} min longer` } : {};
  };
  const checked = `Checked at ${clockAt(now.toISOString(), tz)}`;
  const clear: Piece = { part: "tag", tone: "good", children: "All clear" };
  return [
    sheet(
      "disruptions",
      "Disruptions",
      list([
        line("Your routes", {
          icon: notices.length ? "triangle-alert" : "check",
          tone: notices.length ? "now" : "good",
          note: checked,
          ...(notices.length || !routes.length ? {} : { end: clear }),
        }),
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
