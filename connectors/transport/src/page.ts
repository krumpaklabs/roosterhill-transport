import type {
  Block,
  ConnectorPage,
  Control,
  LegBar,
  LineColour,
  PageWindow,
  Part,
  Row,
  Tag,
  TimelineItem,
} from "@roosterhill/connector";
import { COUNTRIES } from "./countries";
import type { SavedRoute, SavedStop } from "./store";
import { type Departure, type Journey, type Leg, minutesBetween, SOURCES_URL, type Stop } from "./transitous";

// The Transport page (the ModernTransport board): the plan bar, what leaves soon from the Person's stops, their routes
// with a bar per journey, and disruptions on those routes. Every row opens a window with the stops as a timeline.

/** What the page shows for one departure: the next two of a line to one place, and the run of the first. */
export type Soon = {
  stop: SavedStop;
  tz?: string | undefined;
  first: Departure;
  next?: Departure;
  /** The one after `next`, for the departure window's "then 19 and 31 min". */
  after?: Departure;
  trip?: Journey;
};

/** One kept route and the journey to take now (none when the planner found none or failed). */
export type RouteNow = { route: SavedRoute; journey?: Journey | undefined };

/** The last plan made on the page, shown in the Journeys window. */
export type LastPlan = {
  from: string;
  to: string;
  /** The stops' ids, so planning again from the bar asks for the same stops. */
  fromId?: string;
  toId?: string;
  /** "0", "15", "30" or "60" minutes from now, or "leave" or "arrive" at `time`. */
  when: string;
  time?: string;
  journeys: Journey[];
};

/** A search in the Add a stop window, kept until the next one so the window shows it after the page reloads. */
export type Found = {
  q: string;
  stops: Stop[];
  /** The stop picked from the suggestions as the Person typed: ticked already. */
  picked?: string;
};

export type PageData = {
  country: string | null;
  recent: string[];
  stops: SavedStop[];
  soon: Soon[];
  routes: RouteNow[];
  /** The last search in the Add a stop window: what was typed and the stops it found. */
  found: Found | null;
  plan: LastPlan | null;
  /** Set when the planner couldn't be reached, so the page says so once. */
  down: boolean;
  now: Date;
};

export const RAIL = /RAIL|LONG_DISTANCE|COACH_RAIL|TRAIN/;

/** A line's own colours, or the mode's when the operator sends none (GVB's open data has none). */
export function lineColour(mode: string, color?: string, textColor?: string): LineColour {
  if (color) return { color, ink: textColor ?? (dark(color) ? "#ffffff" : "#111111") };
  if (RAIL.test(mode)) return { color: "#ffc917", ink: "#003082" };
  if (mode === "TRAM") return { color: "#2f6fd6", ink: "#ffffff" };
  if (mode === "SUBWAY" || mode === "METRO") return { color: "#1f8a4c", ink: "#ffffff" };
  if (mode === "BUS") return { color: "#7a3fa0", ink: "#ffffff" };
  if (mode === "FERRY") return { color: "#0e7490", ink: "#ffffff" };
  return { color: "#555555", ink: "#ffffff" };
}

function dark(hex: string) {
  const v = Number.parseInt(hex.slice(1), 16);
  const lum = 0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255);
  return lum < 150;
}

const MODE_WORD: Record<string, string> = {
  TRAM: "Tram",
  BUS: "Bus",
  SUBWAY: "Metro",
  METRO: "Metro",
  FERRY: "Ferry",
  TROLLEYBUS: "Trolleybus",
};

/** "Tram 2 to Centraal", or "Intercity to Utrecht Centraal" for a train whose line is its kind. */
export function rideTitle(mode: string, line: string | undefined, headsign: string | undefined) {
  const word = MODE_WORD[mode];
  const name = word ? `${word} ${line ?? ""}`.trim() : (line ?? (RAIL.test(mode) ? "Train" : "Ride"));
  return headsign ? `${name} to ${headsign}` : name;
}

/** The line's short name for its badge: "2", "IC", "52". */
const BADGE: Record<string, string> = { intercity: "IC", sprinter: "SPR", stoptrein: "ST", sneltrein: "SNT" };
export const badge = (line: string | undefined) => {
  const word = (line ?? "").split(" ")[0] ?? "";
  return BADGE[word.toLowerCase()] ?? (word.slice(0, 5) || "•");
};

/** A time as the stop's own clock shows it (08:12). */
export function clockAt(iso: string, tz?: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return d.toLocaleTimeString("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      ...(tz ? { timeZone: tz } : {}),
    });
  } catch {
    return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
  }
}

/** "now", "3 min", or the clock time once it is an hour away. */
function inMinutes(iso: string, now: Date, tz?: string) {
  const m = minutesBetween(now.toISOString(), iso);
  if (m === undefined) return "";
  if (m <= 0) return "now";
  return m < 60 ? `${m} min` : clockAt(iso, tz);
}

/** What stops somewhere, in plain words and a set order: "Train, Metro, Tram, Bus". */
export function modesText(modes: string[] | undefined): string | undefined {
  const words = new Set((modes ?? []).map((m) => (RAIL.test(m) ? "Train" : MODE_WORD[m])).filter(Boolean));
  const order = ["Train", "Metro", "Tram", "Trolleybus", "Bus", "Ferry"].filter((w) => words.has(w));
  return order.length ? order.join(", ") : undefined;
}

/** A stop's town and what stops there, for the line under its name: "Amsterdam · Tram, Bus". */
export const stopDetail = (s: { area?: string | undefined; modes?: string[] | undefined }) =>
  [s.area, modesText(s.modes)].filter(Boolean).join(" · ") || undefined;

/** "Amsterdam, Overtoom" as "Overtoom": OpenOV names a stop with its town first, which the page already shows. */
const town = (name: string) => /^([^,]{2,40}), /.exec(name)?.[1];
export const shortName = (name: string, of?: string) => {
  const t = town(of ?? name);
  return t && name.startsWith(`${t}, `) ? name.slice(t.length + 2) : name;
};

/** "Beograd Plus - Sekretarijat za javni prevoz ...": the operator's name before its long tail. */
export const operator = (agency: string | undefined) => agency?.split(" - ")[0];

function delayTag(cancelled: boolean, delayMin: number | undefined): Tag | undefined {
  if (cancelled) return { text: "Cancelled", tone: "acc" };
  if (delayMin && delayMin > 0) return { text: `+${delayMin} min`, tone: "acc" };
  return undefined;
}

const button = (label: string, extra: Partial<Extract<Control, { kind: "button" }>>): Control => ({
  kind: "button",
  label,
  ...extra,
});

export function transportPage(d: PageData): ConnectorPage {
  const countryName = d.country ? COUNTRIES[d.country] : undefined;
  return {
    controls: [
      button(countryName ?? "Choose a country", {
        icon: "map-pin",
        look: "sec",
        href: "#country",
        menu: true,
      }),
    ],
    blocks: [planBar(d), soonCard(d), routesCard(d), alertsCard(d)],
    windows: [
      countryWindow(d.country, d.recent),
      addStopWindow(d),
      addRouteWindow(d),
      ...d.soon.map((s, i) => departureWindow(s, i, d.now)),
      ...d.routes.flatMap((r, i) =>
        r.journey
          ? [
              journeyWindow(`route-${i}`, r.route.name, r.journey, [
                button("Remove", {
                  danger: true,
                  form: { action: "remove-route", fields: { name: r.route.name } },
                }),
                done,
              ]),
            ]
          : [],
      ),
      ...(d.plan ? journeysWindows(d.plan) : []),
    ],
    credit: { text: "Transitous", href: SOURCES_URL },
  };
}

function planBar(d: PageData): Block {
  const last = d.plan;
  return {
    kind: "bar",
    title: "Plan a journey",
    action: "plan",
    submit: "Go",
    fields: [
      {
        name: "from",
        label: "From",
        value: last?.from ?? "",
        ...(last?.fromId ? { valueId: last.fromId } : {}),
        placeholder: "Stop or station",
        suggest: "stops",
        required: true,
      },
      {
        name: "to",
        label: "To",
        value: last?.to ?? "",
        ...(last?.toId ? { valueId: last.toId } : {}),
        placeholder: "Stop or station",
        suggest: "stops",
        required: true,
      },
      {
        name: "when",
        label: "When",
        grow: 1,
        value: last && /^\d+$/.test(last.when) ? last.when : "0",
        options: [
          { value: "0", label: "Leave now" },
          { value: "15", label: "In 15 min" },
          { value: "30", label: "In 30 min" },
          { value: "60", label: "In an hour" },
        ],
      },
    ],
  };
}

function soonCard(d: PageData): Block {
  const row = (s: Soon, i: number): Row => {
    const dep = s.first;
    const tag = delayTag(dep.cancelled, dep.delayMin);
    const where = [dep.track ? `Track ${dep.track}` : undefined, operator(dep.agency)]
      .filter(Boolean)
      .join(" · ");
    return {
      mark: { text: badge(dep.line), line: lineColour(dep.mode, dep.color, dep.textColor) },
      title: rideTitle(dep.mode, dep.line, dep.headsign),
      ...(tag ? { tags: [tag] } : {}),
      ...(where ? { detail: where } : {}),
      value: inMinutes(dep.time, d.now, s.tz),
      ...(s.next ? { later: inMinutes(s.next.time, d.now, s.tz) } : {}),
      href: `#dep-${i}`,
    };
  };
  const empty = d.down
    ? "The journey planner can't be reached right now."
    : "Add a stop to see what leaves soon.";
  // One group per kept stop, in the Person's order: its name, then what leaves from it. The window ids stay those
  // of d.soon, which lists the stops in the same order.
  const groups: Part[] =
    d.down || d.stops.length === 0
      ? [{ kind: "rows", rows: [], empty }]
      : d.stops.flatMap((stop): Part[] => [
          { kind: "text", text: shortName(stop.name), label: true },
          {
            kind: "rows",
            rows: d.soon.flatMap((s, i) => (s.stop.id === stop.id ? [row(s, i)] : [])),
            empty: "Nothing leaves here in the next while.",
          },
        ]);
  return {
    kind: "card",
    title: "Leaving soon",
    span: "wide",
    aside: [button("Stop", { icon: "plus", look: "sec", href: "#add-stop" })],
    parts: groups,
  };
}

function routesCard(d: PageData): Block {
  return {
    kind: "card",
    title: "Your routes",
    span: "narrow",
    aside: [button("Add a route", { icon: "plus", look: "icon", href: "#add-route" })],
    parts: [
      {
        kind: "rows",
        rows: d.routes.map((r, i): Row => {
          const j = r.journey;
          if (!j) return { title: r.route.name, detail: "No journey found now" };
          const tz = j.legs[0]?.from.tz;
          return {
            title: r.route.name,
            detail: duration(j.minutes),
            legs: legBars(j),
            value: `Leave ${clockAt(j.start, tz)}`,
            href: `#route-${i}`,
          };
        }),
        empty: "Keep a trip you make often, such as home to work.",
      },
    ],
  };
}

function alertsCard(d: PageData): Block {
  const seen = new Set<string>();
  const rows: Row[] = [];
  for (const r of d.routes)
    for (const leg of r.journey?.legs ?? [])
      for (const text of leg.alerts) {
        if (seen.has(text)) continue;
        seen.add(text);
        rows.push({
          title: `${leg.from.name} to ${leg.to.name}`,
          detail: text,
        });
      }
  return {
    kind: "card",
    title: "Disruptions",
    span: "narrow",
    parts: [
      {
        kind: "rows",
        rows: rows.length
          ? rows
          : [{ title: "None on your routes", end: { text: "All clear", tone: "good" } }],
      },
    ],
  };
}

/** A journey as a bar: walks dotted, rides in their line's colours. */
export function legBars(j: Journey): LegBar[] {
  return j.legs.map((l) =>
    l.mode === "WALK"
      ? { minutes: Math.max(1, l.minutes), walk: true }
      : {
          minutes: Math.max(1, l.minutes),
          label: badge(l.line),
          line: lineColour(l.mode, l.color, l.textColor),
        },
  );
}

/** A journey as a timeline: each leg's first stop, the ride or walk, the stops passed, and the last stop. */
export function journeyTimeline(j: Journey): TimelineItem[] {
  const items: TimelineItem[] = [];
  const tz = j.legs[0]?.from.tz;
  const first = j.legs[0]?.from.name;
  const name = (n: string) => shortName(n, first);
  const seg = (l: Leg | undefined): LineColour | "walk" | undefined =>
    !l ? undefined : l.mode === "WALK" ? "walk" : lineColour(l.mode, l.color, l.textColor);
  const rides = (l: Leg | undefined) => l !== undefined && l.mode !== "WALK";
  j.legs.forEach((leg, i) => {
    const before = j.legs[i - 1];
    const after = j.legs[i + 1];
    const own = seg(leg);
    // Where the last ride ends: get off after so many stops. A walk between two rides is a change.
    const where = rides(before)
      ? `Get off · ${(before as Leg).stops.length + 1} stops`
      : leg.from.track
        ? `Track ${leg.from.track}`
        : undefined;
    // Where a run of NS trains starts: its ticket's price (ns.ts).
    const detail = [where, leg.fare ? `2nd class ${euros(leg.fare.cents)}` : undefined]
      .filter(Boolean)
      .join(" · ");
    items.push({
      kind: "stop",
      time: clockAt(leg.from.time, tz),
      name: name(leg.from.name),
      ...(detail ? { detail } : {}),
      ...(before ? { up: seg(before) as LineColour | "walk" } : {}),
      ...(own ? { down: own } : {}),
    });
    if (leg.mode === "WALK") {
      const minutes = Math.max(1, leg.minutes);
      const track = after?.from.track ? ` to track ${after.from.track}` : "";
      const metres = leg.meters ? ` · ${leg.meters} m` : "";
      items.push({
        kind: "walk",
        text:
          rides(before) && rides(after) ? `Change · ${minutes} min${track}` : `Walk ${minutes} min${metres}`,
      });
    } else {
      const line = lineColour(leg.mode, leg.color, leg.textColor);
      const tag =
        delayTag(leg.cancelled, leg.delayMin) ??
        (leg.live ? { text: "On time", tone: "good" as const } : undefined);
      items.push({
        kind: "ride",
        line,
        label: badge(leg.line),
        title: rideTitle(leg.mode, leg.line, leg.headsign),
        ...(tag ? { tag } : {}),
      });
      for (const stop of leg.stops)
        items.push({
          kind: "stop",
          time: clockAt(stop.time, tz),
          name: name(stop.name),
          small: true,
          up: line,
          down: line,
        });
    }
  });
  const last = j.legs[j.legs.length - 1];
  if (last) {
    const up = seg(last);
    items.push({
      kind: "stop",
      time: clockAt(last.to.time, tz),
      name: name(last.to.name),
      ...(up ? { up } : {}),
    });
  }
  return items;
}

function journeyWindow(id: string, title: string, j: Journey, controls: Control[]): PageWindow {
  return {
    id,
    title,
    wide: true,
    parts: [
      { kind: "text", text: `${duration(j.minutes)} · ${transfers(j)}`, muted: true },
      { kind: "timeline", label: title, items: journeyTimeline(j) },
    ],
    controls,
  };
}

/** "08:12 to Utrecht Centraal": when it leaves and where it goes. */
const journeyTitle = (j: Journey) =>
  `${clockAt(j.start, j.legs[0]?.from.tz)} to ${j.legs[j.legs.length - 1]?.to.name ?? ""}`;
const done = button("Done", { look: "pri", href: "#close" });

/** €8.70: a price in whole cents, as the Netherlands writes it on a ticket. */
export const euros = (cents: number) => `€${(cents / 100).toFixed(2)}`;

/** "€8.70": what the journey's priced train rides cost together; nothing when none has a price. */
const fare = (j: Journey) => {
  const priced = j.legs.filter((l) => l.fare);
  return priced.length ? euros(priced.reduce((sum, l) => sum + (l.fare?.cents ?? 0), 0)) : undefined;
};

const transfers = (j: Journey) =>
  j.transfers === 0 ? "No changes" : j.transfers === 1 ? "1 change" : `${j.transfers} changes`;

/** The Journeys window (every option the plan found), one window per option, and the time pickers. */
function journeysWindows(p: LastPlan): PageWindow[] {
  const tz = (j: Journey) => j.legs[0]?.from.tz;
  // The picked stops' ids go with every button here, so planning again asks for the same stops.
  const ids = { ...(p.fromId ? { fromId: p.fromId } : {}), ...(p.toId ? { toId: p.toId } : {}) };
  const keep = { name: `${p.from} to ${p.to}`, from: p.from, to: p.to, ...ids };
  const fastest = p.journeys.length > 1 ? Math.min(...p.journeys.map((j) => j.minutes)) : -1;
  const timed = p.when === "leave" || p.when === "arrive";
  const picker = (id: string, title: string, when: string): PageWindow => ({
    id,
    title,
    form: {
      action: "plan",
      submit: "Show journeys",
      fields: [
        { name: "from", label: "From", kind: "hidden", value: p.from },
        { name: "to", label: "To", kind: "hidden", value: p.to },
        ...Object.entries(ids).map(([name, value]) => ({
          name,
          label: name,
          kind: "hidden" as const,
          value,
        })),
        { name: "when", label: "When", kind: "hidden", value: when },
        { name: "time", label: "Time", kind: "time", value: p.time ?? "", required: true },
      ],
    },
  });
  return [
    {
      id: "journeys",
      title: `To ${p.to}`,
      wide: true,
      parts: [
        {
          kind: "controls",
          controls: [
            {
              kind: "switch",
              label: "When",
              items: [
                { label: "Leave now", on: !timed, form: { action: "plan", fields: { ...keep, when: "0" } } },
                {
                  label: p.when === "leave" ? `Leave ${p.time}` : "Leave at",
                  on: p.when === "leave",
                  href: "#leave-at",
                },
                {
                  label: p.when === "arrive" ? `Arrive by ${p.time}` : "Arrive by",
                  on: p.when === "arrive",
                  href: "#arrive-by",
                },
              ],
            },
          ],
        },
        {
          kind: "rows",
          rows: p.journeys.map((j, i): Row => {
            const price = fare(j);
            return {
              title: `${clockAt(j.start, tz(j))} → ${clockAt(j.end, tz(j))}`,
              ...(j.minutes === fastest ? { tags: [{ text: "Fastest", tone: "acc" as const }] } : {}),
              detail: `${duration(j.minutes)} · ${transfers(j)}`,
              ...(price ? { value: price } : {}),
              legs: legBars(j),
              href: `#journey-${i}`,
            };
          }),
          empty: "No journeys found. Try another time or a nearby stop.",
        },
      ],
      controls: [button("Close", { look: "ghost", href: "#close" })],
    },
    picker("leave-at", "Leave at", "leave"),
    picker("arrive-by", "Arrive by", "arrive"),
    ...p.journeys.map((j, i) =>
      journeyWindow(`journey-${i}`, journeyTitle(j), j, [
        button("Close", { look: "ghost", href: "#journeys" }),
        button("Save as route", { look: "pri", form: { action: "save-route", fields: keep } }),
      ]),
    ),
  ];
}

/** 46 min, or 1 h 13 min. */
const duration = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`);

/** One departure: when it and the next two leave, and the stops around the Person's, with where it is now. */
function departureWindow(s: Soon, i: number, now: Date): PageWindow {
  const dep = s.first;
  const line = lineColour(dep.mode, dep.color, dep.textColor);
  const title = rideTitle(dep.mode, dep.line, dep.headsign);
  const later = [s.next, s.after]
    .filter((d): d is Departure => d !== undefined)
    .map((d) => inMinutes(d.time, now, s.tz));
  const when = inMinutes(dep.time, now, s.tz);
  // "7 min · then 19 and 31 min": the unit once at the end.
  const joined = later.map((t, k) => (k < later.length - 1 ? t.replace(/ min$/, "") : t)).join(" and ");
  const head = { line, label: badge(dep.line), text: later.length ? `${when} · then ${joined}` : when };
  const controls = [
    button("Remove", { danger: true, form: { action: "remove-stop", fields: { id: s.stop.id } } }),
    done,
  ];
  const leg = s.trip?.legs.find((l) => l.mode !== "WALK");
  const all = leg ? [leg.from, ...leg.stops, leg.to] : [];
  const mine = all.findIndex((p) => p.name === s.stop.name || p.name.endsWith(`, ${s.stop.name}`));
  if (mine === -1)
    return { id: `dep-${i}`, title, parts: [{ kind: "timeline", label: title, head, items: [] }], controls };
  // The vehicle is at the last stop whose time has passed, if it has left its first stop at all.
  let here = -1;
  all.forEach((p, k) => {
    if (Date.parse(p.time) <= now.getTime()) here = k;
  });
  // From two stops before the vehicle (or the Person's stop) to the one after the Person's.
  const from = Math.max(0, Math.min(here === -1 ? mine : here, mine) - 2);
  const to = Math.min(all.length - 1, mine + 1);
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

function countryWindow(current: string | null, recent: string[]): PageWindow {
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

function addStopWindow(d: PageData): PageWindow {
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

function addRouteWindow(d: PageData): PageWindow {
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
