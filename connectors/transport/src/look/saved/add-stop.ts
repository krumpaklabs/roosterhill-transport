// Adding a stop: by its name, or one close by.

import type { DrawnWindow, Piece } from "@roosterhill/connector";
import type { PageData } from "../../data";
import { MAX_STOPS } from "../../load";
import { many, say } from "../../words/words";
import { shortName, stopDetail } from "../../words/written";
import { closes, does, done, FROM_MORE, goes, iconOf, line, list, own, sheet } from "../bits";
import type { Kept } from "../read";

export const near = (add: boolean) =>
  own(
    "near",
    add
      ? { list: "near", send: does("stop-add", { stay: "1" }), add }
      : { list: "near", send: does("board") },
  );

/** The stops the Person can walk to, behind More. */
export const nearWindow = () => sheet("near", say("Close to you"), near(false), FROM_MORE);

export function addStopWindow(k: Kept): DrawnWindow {
  if (k.stops.length >= MAX_STOPS)
    return sheet(
      "add-stop",
      say("Add a stop"),
      [
        { part: "status", icon: "info", children: say("Four stops show here. Take one out to add another.") },
        list(
          k.stops.map((s) =>
            line(shortName(s.name), {
              icon: "bus",
              end: {
                part: "icon-button",
                icon: "trash-2",
                label: say("Remove {stop}", { stop: shortName(s.name) }),
                send: does("stop-remove", { id: s.id, back: "add-stop" }),
              },
            }),
          ),
        ),
      ],
      { foot: done() },
    );
  const found = k.found?.stops ?? [];
  const row = (
    s: PageData["stops"][number] & { area?: string | undefined; modes?: string[] | undefined },
  ) => {
    const mine = k.stops.some((x) => x.id === s.id);
    const note = mine ? say("Your stop already") : stopDetail(s)?.replace(" · ", ", ");
    const name = shortName(s.name);
    return line(name, {
      icon: iconOf(s.modes?.[0] ?? ""),
      ...(note ? { note } : {}),
      end: mine
        ? { part: "tag", children: say("Added") }
        : {
            part: "tick",
            on: s.id === found.find((f) => !k.stops.some((x) => x.id === f.id))?.id,
            label: name,
            name: "ids",
            value: s.id,
          },
    });
  };
  return sheet(
    "add-stop",
    say("Add a stop"),
    [
      {
        part: "search",
        label: say("Stop or station"),
        name: "q",
        value: k.found?.q ?? "",
        send: does("stop-find"),
      },
      ...(k.found
        ? [
            found.length
              ? list(found.map(row))
              : ({
                  part: "blank",
                  icon: "search",
                  title: say("No stop found"),
                  note: say("Try fewer letters, or pick it on the map."),
                  children: goes(say("Pick on the map"), "#close"),
                } as Piece),
          ]
        : []),
      { part: "heading", text: say("Close to you") },
      near(true),
    ],
    {
      note: many(MAX_STOPS, "Up to {n} stop shows here", "Up to {n} stops show here"),
      form: does("stops-add"),
      foot: [
        closes(),
        own("add-ticked", { none: say("Add"), one: say("Add 1 stop"), many: say("Add # stops") }),
      ],
    },
  );
}
