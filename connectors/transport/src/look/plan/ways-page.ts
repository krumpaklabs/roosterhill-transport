// All ways to get there: From and To, when and how, and the journeys found with the ones before and after them.
import type { DrawnPage, Piece } from "@roosterhill/connector";
import { datesIn } from "@roosterhill/connector/words";
import type { LastPlan } from "../../data";
import { say } from "../../words/words";
import { clockAt, isHere, shortName } from "../../words/written";
import { area, dayIn, does, fare, goes, own, PAGE, sends, zone } from "../bits";
import { mapPart } from "../map/map-part";
import type { Kept } from "../read";
import { destinationWindow } from "../saved/destinations-area";
import { howWindow, placeWindows, whenWindow } from "./places-windows";
import { bestOf } from "./plans";
import { fastestOf, wayRow } from "./ways-list";

const shortDay = datesIn({ day: "numeric", month: "short", timeZone: "UTC" });

/** "Now", "Leave 08:00", "Arrive 09:00, 26 Dec". */
function whenSays({ when, time, day }: LastPlan, today: string) {
  if (when === "0" || !time) return say("Now");
  const on = day && day !== today ? `, ${shortDay.format(new Date(`${day}T12:00:00Z`))}` : "";
  const at = `${time}${on}`;
  return when === "arrive" ? say("Arrive {clock}", { clock: at }) : say("Leave {time}", { time: at });
}

/** No way at this time: when the first one is, and how to change the question. */
function none({ first }: LastPlan, now: Date, tz: string | undefined): Piece {
  if (!first)
    return {
      part: "blank",
      icon: "bus",
      title: say("No journey found"),
      note: say("Try another time or a stop nearby."),
      children: [goes(say("Change the time"), "#when", { kind: "main" }), goes(say("Change how"), "#how")],
    };
  const day = dayIn(new Date(first), tz);
  const tomorrow = day === dayIn(new Date(now.getTime() + 86_400_000), tz);
  const clock = clockAt(first, tz);
  const on = datesIn({ day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) }).format(
    new Date(first),
  );
  return {
    part: "blank",
    icon: "search",
    title: say("No way at this time"),
    note: tomorrow
      ? say("The first one is tomorrow at {clock}.", { clock })
      : say("The first one is on {day} at {clock}.", { day: on, clock }),
    children: [
      sends(
        tomorrow ? say("Show tomorrow") : say("Show that day"),
        does("when", { when: "leave", day, time: clock }),
        {
          kind: "main",
        },
      ),
      goes(say("Change how"), "#how"),
    ],
  };
}

export function waysPage(k: Kept, now: Date, tz: string | undefined): DrawnPage | null {
  const plan = k.plan;
  if (!plan) return null;
  const { journeys } = plan;
  const zoned = journeys[0] ? zone(journeys[0]) : tz;
  const today = dayIn(now, zoned);
  const fastest = fastestOf(journeys);
  const best = journeys[bestOf(journeys, now)];
  const price = best && fare(best);
  const { from, to } = k.draft;
  const kept = k.destinations.some((d) => d.to.place === to?.place);
  const found: Piece = journeys.length
    ? own("ways", {
        rows: journeys.map((j, i) => wayRow(j, { href: `${PAGE}/way-${i}`, fastest: i === fastest })),
      })
    : none(plan, now, zoned);
  const pages: Piece = {
    part: "buttons",
    children: [
      ...(plan.earlier ? [sends(say("Earlier"), does("page", { which: "earlier" }))] : []),
      ...(plan.later ? [sends(say("Later"), does("page", { which: "later" }))] : []),
    ],
  };
  return {
    title: say("To {stop}", { stop: shortName(plan.to) }),
    back: { href: PAGE, label: say("Transport") },
    ...(kept || isHere(plan.to)
      ? {}
      : {
          actions: {
            part: "button",
            label: say("Save as a destination"),
            icon: "heart",
            href: "#destination-new",
          } as Piece,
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
                  goes(say("How"), "#how", { opens: true }),
                ],
              },
            ],
          },
          area(undefined, [
            ...(price ? [{ part: "note" as const, children: say("{price}, 2nd class", { price }) }] : []),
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
      destinationWindow("destination-new", { to: k.draft.to }),
    ],
  };
}
