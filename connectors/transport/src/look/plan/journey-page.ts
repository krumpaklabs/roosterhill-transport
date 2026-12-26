// One journey: when to leave, its steps, what to take when it is missed, and its way on the map.
import type { DrawnPage, DrawnWindow, Piece } from "@roosterhill/connector";
import { numeral } from "@roosterhill/connector/words";
import { endOf, liveJourney } from "../../follow/follow";
import type { Journey, Leg } from "../../journeys/legs";
import { journeyKey } from "../../journeys/legs";
import { say } from "../../words/words";
import { shortName } from "../../words/written";
import {
  area,
  big,
  changes,
  clockOf,
  dayIn,
  does,
  fare,
  goes,
  iconOf,
  isLate,
  isWalk,
  line,
  list,
  long,
  nameOf,
  own,
  PAGE,
  ridesOf,
  sends,
  sheet,
  stopsOn,
  titleOf,
  trackOf,
  until,
  zone,
} from "../bits";
import { stopsWindow } from "../follow/follow-part";
import { mapPart } from "../map/map-part";
import type { Kept } from "../read";
import { routeWindow } from "../saved/routes-area";
import { whenWindow } from "./places-windows";
import type { Tools } from "./plans";
import { wayRow } from "./ways-list";

/** Later ways shown for who misses it. */
const LATER = 2;

const onFoot = (l: Leg) => {
  const m = say("Walk {n} min", { n: Math.max(1, l.minutes) });
  return l.meters
    ? `${m}, ${l.meters < 1000 ? `${Math.round(l.meters)} m` : `${numeral(l.meters / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`}`
    : m;
};

/** A journey's steps with their times, for the page and the chat card. */
export function stepRows(j: Journey, start: string | undefined): Piece {
  const clock = clockOf(j);
  const { legs } = j;
  const end = shortName(endOf(j));
  const home = !start || /^home$/i.test(start);
  type Step = Extract<Piece, { part: "own"; name: "legs" }>["data"]["steps"][number];
  const steps = legs.flatMap((l, i): Step[] => {
    const [before, after] = [legs[i - 1], legs[i + 1]];
    if (isWalk(l)) {
      if (before && after) return [];
      if (before)
        return [
          {
            time: clock(l.from.time),
            icon: "walk",
            title: say("Walk to {to}", { to: end }),
            note: onFoot(l),
          },
        ];
      return [
        {
          time: clock(l.from.time),
          icon: home ? "house" : "walk",
          now: true,
          title: home ? say("Leave home") : say("Leave {stop}", { stop: shortName(start) }),
          note: onFoot(l),
        },
      ];
    }
    const next = legs.slice(i + 1).find((x) => !isWalk(x));
    const walk = isWalk(after) ? Math.max(1, (after as Leg).minutes) : 0;
    const track = trackOf(l.mode, l.from.track);
    const off = trackOf(l.mode, l.to.track);
    const to = next && trackOf(next.mode, next.from.track)?.toLowerCase();
    const tag = l.cancelled
      ? { text: say("Cancelled"), tone: "bad" as const }
      : isLate(l)
        ? { text: say("{n} min late", { n: l.delayMin ?? 0 }), tone: "bad" as const }
        : undefined;
    return [
      {
        time: clock(l.from.time),
        icon: iconOf(l.mode),
        title: titleOf(l),
        ...(track ? { track } : {}),
        note: stopsOn(l),
        ...(tag ? { tag } : {}),
      },
      ...(next
        ? [
            {
              time: clock(l.to.time),
              icon: "arrow-left-right",
              title: say("Change at {stop}", { stop: shortName(l.to.name) }),
              ...(walk
                ? {
                    note: to
                      ? say("Walk to {to}, {n} min", { to, n: walk })
                      : say("Walk {n} min", { n: walk }),
                  }
                : to
                  ? { note: say("To {to}", { to }) }
                  : {}),
            },
          ]
        : [
            {
              time: clock(l.to.time),
              icon: "map-pin",
              title: shortName(l.to.name),
              ...(off ? { track: off } : {}),
            },
          ]),
    ];
  });
  const last = legs.at(-1);
  if (isWalk(last) && legs.length > 1) steps.push({ time: clock(j.end), icon: "map-pin", title: end });
  return own("legs", { steps });
}

/** "Leave in 12 min", and how it runs. */
function nowBox(j: Journey, now: Date): Piece {
  const rides = ridesOf(j);
  const [first] = rides;
  const minutes = until(j.start, now);
  const lead =
    isWalk(j.legs[0]) || !first ? say("Leave|a journey") : say("{name} leaves", { name: nameOf(first) });
  const gone = rides.find((l) => l.cancelled);
  const late = rides.find(isLate);
  const how = gone
    ? say("{name} at {clock} is cancelled", { name: nameOf(gone), clock: clockOf(j)(gone.from.time) })
    : late
      ? say("{name} is {n} min late", { name: nameOf(late), n: late.delayMin ?? 0 })
      : rides.some((l) => l.live)
        ? say("On time")
        : rides.length
          ? say("By the timetable")
          : say("On foot all the way");
  const title =
    minutes < 0
      ? say("Left at {clock}", { clock: clockOf(j)(j.start) })
      : minutes === 0
        ? say("{lead} now", { lead })
        : minutes < 60
          ? say("{lead} in {long}", { lead, long: long(minutes) })
          : say("{lead} at {clock}", { lead, clock: clockOf(j)(j.start) });
  return own("now", {
    icon: gone ? "triangle-alert" : first ? iconOf(first.mode) : "walk",
    tone: gone ? "bad" : "now",
    title,
    note: how,
  });
}

/** The journey in words, to send to someone: nothing of where the Person is. */
export function inWords(j: Journey) {
  const clock = clockOf(j);
  const rides = ridesOf(j).map((l) => {
    const track = trackOf(l.mode, l.from.track);
    return [
      say("{clock} {title} from {stop}", {
        clock: clock(l.from.time),
        title: titleOf(l),
        stop: shortName(l.from.name),
      }),
      ...(track ? [track.toLowerCase()] : []),
    ].join(", ");
  });
  return [
    say("To {end}: leave {clock}, there {arrives}.", {
      end: endOf(j),
      clock: clock(j.start),
      arrives: clock(j.end),
    }),
    ...rides,
  ].join("\n");
}

const sendWindow = (j: Journey): DrawnWindow => {
  const words = inWords(j);
  return sheet(
    "send",
    say("Send to someone"),
    list([
      line(say("Send the journey"), {
        icon: "users",
        note: say("In an app of yours"),
        end: { part: "button", label: say("Send"), copy: words, share: true },
      }),
      line(say("Copy the journey"), {
        icon: "copy",
        note: say("Its times, lines and tracks"),
        end: { part: "button", label: say("Copy"), copy: words },
      }),
    ]),
    {
      note: say("They see the trains, not where you are"),
      back: { href: "#more", label: say("Back to More") },
    },
  );
};

export async function journeyPage(k: Kept, n: number, { planner, now }: Tools): Promise<DrawnPage | null> {
  const plan = k.plan;
  const planned = plan?.journeys[n];
  if (!plan || !planned) return null;
  const j = await liveJourney(planner, { journey: planned, step: 0, lead: true }).catch(() => planned);
  const clock = clockOf(j);
  const price = fare(j);
  const over = Date.parse(j.end) < now.getTime();
  const later = plan.journeys.flatMap((o, i) =>
    i !== n && Date.parse(o.start) > Date.parse(planned.start) && !o.legs.some((l) => l.cancelled)
      ? [wayRow(o, { href: `${PAGE}/way-${i}` })]
      : [],
  );
  const start = k.draft.from?.name ?? plan.from;
  const { value, unit } = big(j.minutes);
  const facts = [
    say("{from} to {to}|times", { from: clock(j.start), to: clock(j.end) }),
    `${value}${unit ? ` ${unit}` : ""}`,
    price && say("{price} in 2nd class", { price }),
  ];
  const kept = k.routes.some((r) => r.from.place === plan.fromPlace && r.to.place === plan.toPlace);
  const rides = ridesOf(j).length > 0;
  const left: Piece[] = [
    {
      part: "area",
      children: [
        nowBox(j, now),
        ...(over
          ? []
          : [
              sends(say("Follow"), does("follow-way", { way: journeyKey(planned, n) }), {
                kind: "main",
                icon: "play",
                wide: true,
              }),
            ]),
      ],
    },
    area(say("Your journey"), [
      stepRows(j, start),
      ...(rides ? [goes(say("All stops"), "#stops", { wide: true })] : []),
    ]),
    ...(later.length ? [area(say("If you miss it"), own("ways", { rows: later.slice(0, LATER) }))] : []),
  ];
  return {
    title: say("To {stop}", { stop: shortName(plan.to) }),
    short: say("this journey"),
    note: facts.filter(Boolean).join(", "),
    back: { href: PAGE, label: say("Transport") },
    ...(kept
      ? {}
      : {
          actions: {
            part: "icon-button",
            icon: "heart",
            label: say("Save this route"),
            href: "#route-new",
          } as Piece,
        }),
    more: [
      line(say("Leave earlier or later"), { icon: "clock", href: "#when" }),
      own("calendar", {
        label: say("In my calendar"),
        title: say("To {stop}", { stop: shortName(plan.to) }),
        from: j.start,
        to: j.end,
        place: shortName(j.legs[0]?.from.name ?? ""),
        note: `${inWords(j)}\n${changes(j)}`,
      }),
      line(say("Send to someone"), {
        icon: "users",
        note: say("They see the trains, not where you are"),
        href: "#send",
      }),
    ],
    children: { part: "columns", columns: [left, mapPart(k, "journey", { journey: j })] },
    windows: [
      whenWindow(k, dayIn(now, zone(j))),
      sendWindow(j),
      ...(rides ? [stopsWindow("stops", j, now)] : []),
      routeWindow("route-new", asRoute(k)),
    ],
  };
}

/** From and To of the last plan, as a route to keep. */
export const asRoute = (k: Kept) => {
  const { from, to } = k.draft;
  return {
    ...(from ? { from: { name: from.name, place: from.place } } : {}),
    ...(to ? { to: { name: to.name, place: to.place } } : {}),
  };
};
