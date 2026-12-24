// A journey on the page and in the chat: its bar and rides, its timeline, and the windows of a plan's options.
import type {
  Control,
  LegBar,
  LineColour,
  PageWindow,
  Part,
  Row,
  Tag,
  TimelineItem,
} from "@roosterhill/connector";
import type { LastPlan } from "../data";
import { badge, lineColour, RAIL, rideTitle } from "../stations/lines";
import { button, clockAt, duration, euros, shortName, transfers } from "../words";
import type { Journey, Leg } from "./legs";

/** A journey's times, length, bar and rides, each ride with its direction (kit/journey). */
export function journeyPart(j: Journey): Extract<Part, { kind: "journey" }> {
  const tz = j.legs[0]?.from.tz;
  const rides = j.legs.filter((l) => l.mode !== "WALK");
  return {
    kind: "journey",
    start: clockAt(j.start, tz),
    end: clockAt(j.end, tz),
    duration: duration(j.minutes),
    note: transfers(j),
    legs: legBars(j),
    rides: rides.map((l) => ({
      mark: { label: badge(l.line), line: lineColour(l.mode, l.color, l.textColor, l.line) },
      title: rideTitle(l.mode, l.line, undefined),
      to: l.headsign ?? shortName(l.to.name),
      note: l.from.track
        ? `${RAIL.test(l.mode) ? "track" : "platform"} ${l.from.track}`
        : `${l.stops.length + 1} stops`,
    })),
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
          line: lineColour(l.mode, l.color, l.textColor, l.line),
        },
  );
}

function delayTag(cancelled: boolean, delayMin: number | undefined): Tag | undefined {
  if (cancelled) return { text: "Cancelled", tone: "acc" };
  if (delayMin && delayMin > 0) return { text: `+${delayMin} min`, tone: "acc" };
  return undefined;
}

/**
 * A journey as a timeline: each leg's first stop, the ride or walk, the stops passed, and the last stop. `brief` (a
 * chat card) leaves out the stops passed and says each ride's direction, stops and minutes instead.
 */
export function journeyTimeline(j: Journey, brief = false): TimelineItem[] {
  const items: TimelineItem[] = [];
  const tz = j.legs[0]?.from.tz;
  const first = j.legs[0]?.from.name;
  const name = (n: string) => shortName(n, first);
  const seg = (l: Leg | undefined): LineColour | "walk" | undefined =>
    !l ? undefined : l.mode === "WALK" ? "walk" : lineColour(l.mode, l.color, l.textColor, l.line);
  const rides = (l: Leg | undefined) => l !== undefined && l.mode !== "WALK";
  j.legs.forEach((leg, i) => {
    const before = j.legs[i - 1];
    const after = j.legs[i + 1];
    const own = seg(leg);
    // Where the last ride ends: get off after so many stops. A walk between two rides is a change.
    // (A brief timeline says the stops on the ride itself.)
    const where = rides(before)
      ? brief
        ? undefined
        : `Get off · ${(before as Leg).stops.length + 1} stops`
      : leg.from.track
        ? `Track ${leg.from.track}`
        : undefined;
    // Where a run of NS trains starts: its ticket's price (ns.ts). A brief timeline says it on the ride.
    const price = leg.fare ? `2nd class ${euros(leg.fare.cents)}` : undefined;
    const detail = [where, brief ? undefined : price].filter(Boolean).join(" · ");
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
      const line = lineColour(leg.mode, leg.color, leg.textColor, leg.line);
      const tag =
        delayTag(leg.cancelled, leg.delayMin) ??
        (leg.live ? { text: "On time", tone: "good" as const } : undefined);
      items.push({
        kind: "ride",
        line,
        label: badge(leg.line),
        title: brief
          ? `${rideTitle(leg.mode, leg.line, undefined)} → ${leg.headsign ?? name(leg.to.name)}`
          : rideTitle(leg.mode, leg.line, leg.headsign),
        ...(brief
          ? {
              sub: [`${leg.stops.length + 1} stops`, duration(Math.max(1, leg.minutes)), price]
                .filter(Boolean)
                .join(" · "),
            }
          : {}),
        ...(tag ? { tag } : {}),
      });
      if (!brief)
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

export function journeyWindow(id: string, title: string, j: Journey, controls: Control[]): PageWindow {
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

/** "€8.70": what the journey's priced train rides cost together; nothing when none has a price. */
const fare = (j: Journey) => {
  const priced = j.legs.filter((l) => l.fare);
  return priced.length ? euros(priced.reduce((sum, l) => sum + (l.fare?.cents ?? 0), 0)) : undefined;
};

/** Tells one of a plan's journeys from the others, and from those of another plan. */
export const journeyKey = (j: Journey, i: number) => `${j.start}/${j.end}/${i}`;

/** The Journeys window (every option the plan found), one window per option, and the time pickers. */
export function journeysWindows(p: LastPlan): PageWindow[] {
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
        button("Save as route", { look: "sec", form: { action: "save-route", fields: keep } }),
        button("Follow", { look: "pri", form: { action: "follow", fields: { key: journeyKey(j, i) } } }),
      ]),
    ),
  ];
}
