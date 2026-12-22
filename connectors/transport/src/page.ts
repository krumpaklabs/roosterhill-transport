// The Transport page (board TransportMap): the plan bar, everything that leaves from the Person's stops, their routes
// with a bar per journey, and disruptions on those routes. Every row opens a window with the stops as a timeline.
import type { Block, ConnectorPage, Control, Part, Row } from "@roosterhill/connector";
import { COUNTRIES } from "./countries";
import type { PageData } from "./data";
import { journeyPart, journeysWindows, journeyWindow } from "./journeys";
import { stationPart } from "./station";
import { SOURCES_URL } from "./transitous";
import { addRouteWindow, addStopWindow, countryWindow, departureWindow, done } from "./windows";
import { button, shortName } from "./words";

/** Under a stop, per kind of transport: the platforms shown, and the lines on each. The Hub folds most of them. */
const MAX_WAYS = 24;
const MAX_PER_WAY = 8;

export function transportPage(d: PageData): ConnectorPage {
  return {
    controls: [countrySwitch(d)],
    blocks: [planBar(d), soonCard(d), routesCard(d), alertsCard(d)],
    windows: [
      countryWindow(d.country, d.recent),
      addStopWindow(d),
      addRouteWindow(),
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

/** The countries used lately, one tap each, always in the same order; the globe opens all of them. */
function countrySwitch(d: PageData): Control {
  if (!d.country)
    return button("Choose a country", { icon: "map-pin", look: "sec", href: "#country", menu: true });
  const recent = d.recent
    .filter((c) => c in COUNTRIES)
    .sort((a, b) => (COUNTRIES[a] ?? a).localeCompare(COUNTRIES[b] ?? b));
  return {
    kind: "switch",
    label: "Country",
    items: [
      ...recent.map((c) => ({
        label: COUNTRIES[c] ?? c,
        on: c === d.country,
        form: { action: "country", fields: { country: c } },
      })),
      { label: "Another country", icon: "globe", href: "#country" },
    ],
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
  const empty = d.down
    ? "The journey planner can't be reached right now."
    : "Add a stop to see what leaves soon.";
  // One sign per kept stop, in the Person's order, with all that leaves from it. Each line opens its window, whose id
  // is its place in d.soon.
  const parts: Part[] =
    d.down || d.stops.length === 0
      ? [{ kind: "rows", rows: [], empty }]
      : d.stops.map((stop) => {
          const mine = d.soon.flatMap((s, i) => (s.stop.id === stop.id ? [{ ...s, href: `#dep-${i}` }] : []));
          return stationPart({
            id: stop.id,
            name: shortName(stop.name),
            tz: mine[0]?.tz,
            lines: mine,
            now: d.now,
            perWay: MAX_PER_WAY,
            ways: MAX_WAYS,
            empty: "Nothing leaves here in the next while.",
          });
        });
  return {
    kind: "card",
    title: "Your stops",
    span: "wide",
    aside: [button("Stop", { icon: "plus", look: "sec", href: "#add-stop" })],
    parts,
  };
}

function routesCard(d: PageData): Block {
  return {
    kind: "card",
    title: "Your routes",
    span: "narrow",
    aside: [button("Add a route", { icon: "plus", look: "icon", href: "#add-route" })],
    parts: d.routes.length
      ? d.routes.map((r, i): Part => {
          const j = r.journey;
          if (!j) return { kind: "rows", rows: [{ title: r.route.name, detail: "No journey found now" }] };
          return { ...journeyPart(j), name: r.route.name, href: `#route-${i}` };
        })
      : [{ kind: "rows", rows: [], empty: "Keep a trip you make often, such as home to work." }],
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
    ...(rows.length
      ? {}
      : {
          aside: [
            d.routes.length
              ? { kind: "text" as const, text: "All clear", tone: "good-status" as const }
              : { kind: "text" as const, text: "No routes yet", tone: "status" as const },
          ],
        }),
    parts: rows.length ? [{ kind: "rows", rows }] : [],
  };
}
