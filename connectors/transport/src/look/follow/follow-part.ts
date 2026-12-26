// The journey followed on the map, and its windows: every stop, what to be told of, and whether to stop.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { Followed } from "@roosterhill/connector/own/transport";
import type { Following, PageData } from "../../data";
import { endOf } from "../../follow/follow";
import type { Journey } from "../../journeys/legs";
import { many, say } from "../../words/words";
import { shortName } from "../../words/written";
import { closes, does, nameOf, own, ridesOf, sends, sheet, zone } from "../bits";
import { stopTimes } from "../saved/departure-window";
import { stepsFor } from "./steps";

/** The windows of a journey followed. */
const ALL = "following";
const TELL = "tell";
const STOPPING = "stopping";

export function followedNow(
  f: Following,
  planned: Journey,
  notify: PageData["notify"],
  now: Date,
  kept: boolean,
): Followed {
  const steps = stepsFor({ ...f, planned }, now);
  const phone: Piece | undefined = notify && {
    part: "switch",
    on: notify.on,
    label: say("Notify me"),
    // Off is for the phone it is pressed on.
    send: does("follow-notify", { endpoint: "" }),
    push: { key: notify.key, subscribe: "push-subscribe" },
  };
  return {
    key: f.key,
    title: say("To {end}", { end: endOf(f.journey) }),
    step: Math.min(f.step, steps.length - 1),
    at: f.at,
    action: "follow-step",
    stop: does("follow-stop", { key: f.key }),
    all: `#${ALL}`,
    tell: `#${TELL}`,
    stopping: `#${STOPPING}`,
    // A walk alone has nothing to tell of.
    ...(phone && ridesOf(f.journey).length ? { notify: phone } : {}),
    ...(kept ? {} : { keep: "#destination-new" }),
    steps,
  };
}

/** Every stop of a journey, a list per ride. */
export function stopsWindow(id: string, j: Journey, now?: Date): DrawnWindow {
  const rides = ridesOf(j);
  const n = rides.reduce((sum, l) => sum + l.stops.length + 1, 0);
  return sheet(
    id,
    many(n, "{n} stop", "{n} stops"),
    own("stops", {
      groups: rides.map((l) => ({
        ...(rides.length > 1
          ? { title: say("{name} to {headsign}", { name: nameOf(l), headsign: shortName(l.to.name) }) }
          : {}),
        stops: stopTimes(l, zone(j), now),
      })),
    }),
  );
}

export const followWindows = (f: Following, now: Date): DrawnWindow[] => [
  stopsWindow(ALL, f.journey, now),
  sheet(
    STOPPING,
    say("Stop following?"),
    { part: "note", children: say("You get no more messages about this journey.") },
    {
      foot: [
        closes(say("Keep following")),
        sends(say("Stop"), does("follow-stop", { key: f.key }), { kind: "main" }),
      ],
    },
  ),
];
