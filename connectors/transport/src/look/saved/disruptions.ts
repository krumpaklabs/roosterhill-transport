// Disruptions: what goes on along the way to the destinations, as it was when the Person asked.
import type { DrawnWindow, Piece } from "@roosterhill/connector";
import { datesIn } from "@roosterhill/connector/words";
import type { WayNotice } from "../../data";
import { MAX_WAYS } from "../../load";
import { say } from "../../words/words";
import { clockAt } from "../../words/written";
import { FROM_MORE, line, list, placeIcon, sends, sheet } from "../bits";
import type { Kept } from "../read";
import { setsOut } from "./destinations-area";

const dayOf = (iso: string, tz: string | undefined, now: Date) => {
  const days = datesIn({ day: "numeric", month: "long", ...(tz ? { timeZone: tz } : {}) });
  const on = days.format(new Date(iso));
  return on === days.format(now) ? say("Today") : on;
};

const when = (n: WayNotice, now: Date) => {
  if (!n.from && !n.to) return undefined;
  if (n.from && n.to && dayOf(n.from, n.tz, now) === dayOf(n.to, n.tz, now)) {
    const [from, to] = [clockAt(n.from, n.tz), clockAt(n.to, n.tz)];
    // An operator's day goes from the first train to the last.
    const whole = from <= "06:00" && to >= "23:00";
    return `${dayOf(n.from, n.tz, now)}, ${whole ? say("all day") : say("{from} to {to}|times", { from, to })}`;
  }
  const at = (iso: string) => `${dayOf(iso, n.tz, now)}, ${clockAt(iso, n.tz)}`;
  if (n.from && n.to) return say("{from} to {to}|times", { from: at(n.from), to: at(n.to) });
  return n.from
    ? say("From {day}|time", { day: at(n.from) })
    : say("Until {day}", { day: at(n.to as string) });
};

/** Disruptions as they were when the Person asked for them (behind More), and a window for each notice. */
export function disruptionWindows(k: Kept, now: Date, tz: string | undefined): DrawnWindow[] {
  if (!k.checked) return [];
  const goTo = (name: string) => setsOut(k, "go", name);
  const { asked, notices, trouble, late } = k.checked;
  const longer = (name: string) =>
    late[name] ? { note: say("Takes {n} min longer", { n: late[name] }) } : {};
  const wrong = notices.length + trouble.length > 0;
  const clear: Piece = { part: "tag", tone: "good", children: say("All clear") };
  return [
    sheet(
      "disruptions",
      say("Disruptions"),
      list([
        line(say("On the way to your destinations"), {
          icon: wrong ? "triangle-alert" : "check",
          tone: wrong ? "now" : "good",
          note: [
            k.destinations.length > MAX_WAYS ? say("The first {n}", { n: MAX_WAYS }) : "",
            say("Checked at {clock}", { clock: clockAt(new Date(asked).toISOString(), tz) }),
          ]
            .filter(Boolean)
            .join(", "),
          ...(wrong ? {} : { end: clear }),
        }),
        ...trouble.map(({ name, title }) =>
          line(title, { icon: "info", note: name, end: sends(say("See"), goTo(name)) }),
        ),
        ...notices.map((n, i) =>
          line(n.title, { icon: "info", note: when(n, now) ?? n.names.join(", "), href: `#notice-${i}` }),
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
            ...n.names.map((name) =>
              line(say("On the way to {name}", { name }), {
                icon: placeIcon(name),
                ...longer(name),
                end: sends(say("See"), goTo(name)),
              }),
            ),
          ]),
        ],
        { back: { href: "#disruptions", label: say("Back to Disruptions") } },
      ),
    ),
  ];
}
