// All ways to get there: From and To, when and how, and the journeys found with the ones before and after them.
import type { NewPage, Piece } from "@roosterhill/connector";
import type { LastPlan } from "../../data";
import { clockAt, shortName } from "../../words";
import { area, dayIn, does, fare, goes, own, PAGE, sends, zone } from "../bits";
import { mapPart } from "../map/map-part";
import type { Kept } from "../read";
import { routeWindow } from "../saved/routes-area";
import { asRoute } from "./journey-page";
import { howWindow, placeWindows, whenWindow } from "./places-windows";
import { bestOf } from "./plans";
import { fastestOf, wayRow } from "./ways-list";

/** "Now", "Leave 08:00", "Arrive 09:00, 26 Dec". */
function whenSays({ when, time, day }: LastPlan, today: string) {
  if (when === "0" || !time) return "Now";
  const on =
    day && day !== today
      ? `, ${new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`
      : "";
  return `${when === "arrive" ? "Arrive" : "Leave"} ${time}${on}`;
}

/** No way at this time: when the first one is, and how to change the question. */
function none({ first }: LastPlan, now: Date, tz: string | undefined): Piece {
  if (!first)
    return {
      part: "blank",
      icon: "bus",
      title: "No journey found",
      note: "Try another time or a stop nearby.",
      children: [goes("Change the time", "#when", { kind: "main" }), goes("Change how", "#how")],
    };
  const day = dayIn(new Date(first), tz);
  const tomorrow = day === dayIn(new Date(now.getTime() + 86_400_000), tz);
  const said = tomorrow
    ? "tomorrow"
    : `on ${new Date(first).toLocaleDateString("en-GB", { day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) })}`;
  return {
    part: "blank",
    icon: "search",
    title: "No way at this time",
    note: `The first one is ${said} at ${clockAt(first, tz)}.`,
    children: [
      sends(
        tomorrow ? "Show tomorrow" : "Show that day",
        does("when", { when: "leave", day, time: clockAt(first, tz) }),
        {
          kind: "main",
        },
      ),
      goes("Change how", "#how"),
    ],
  };
}

export function waysPage(k: Kept, now: Date, tz: string | undefined): NewPage | null {
  const plan = k.plan;
  if (!plan) return null;
  const { journeys } = plan;
  const zoned = journeys[0] ? zone(journeys[0]) : tz;
  const today = dayIn(now, zoned);
  const fastest = fastestOf(journeys);
  const best = journeys[bestOf(journeys, now)];
  const price = best && fare(best);
  const { from, to } = k.draft;
  const kept = k.routes.some((r) => r.from.place === from?.place && r.to.place === to?.place);
  const found: Piece = journeys.length
    ? own("ways", {
        rows: journeys.map((j, i) => wayRow(j, { href: `${PAGE}/way-${i}`, fastest: i === fastest })),
      })
    : none(plan, now, zoned);
  const pages: Piece = {
    part: "buttons",
    children: [
      ...(plan.earlier ? [sends("Earlier", does("page", { which: "earlier" }))] : []),
      ...(plan.later ? [sends("Later", does("page", { which: "later" }))] : []),
    ],
  };
  return {
    look: "new",
    title: `To ${shortName(plan.to)}`,
    back: { href: PAGE, label: "Transport" },
    ...(kept
      ? {}
      : {
          actions: { part: "button", label: "Save this route", icon: "heart", href: "#route-new" } as Piece,
        }),
    children: {
      part: "columns",
      columns: [
        [
          {
            part: "area",
            children: [
              own("ends", {
                ...(from ? { from: shortName(from.name) } : {}),
                ...(to ? { to: shortName(to.name) } : {}),
                swap: does("swap", { again: "1" }),
              }),
              {
                part: "buttons",
                children: [
                  goes(whenSays(plan, today), "#when", { opens: true }),
                  goes("How", "#how", { opens: true }),
                ],
              },
            ],
          },
          area(undefined, [
            ...(price ? [{ part: "note" as const, children: `${price}, 2nd class` }] : []),
            found,
            ...(journeys.length && (plan.earlier || plan.later) ? [pages] : []),
          ]),
        ],
        mapPart(k, "ways", { journey: best }),
      ],
    },
    windows: [
      ...placeWindows(k, true),
      whenWindow(k, today),
      howWindow(k, true),
      routeWindow("route-new", asRoute(k)),
    ],
  };
}
