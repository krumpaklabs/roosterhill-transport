// Transit pieces of a page (Transport, Flights' journeys): line colours, journey bars, timelines, a stop's directions.
import type { Tag } from "./page";

/** A transit line's own colours, as `#rrggbb`: its badge or bar in that colour, its text in `ink`. */
export type LineColour = { color: string; ink: string };

/**
 * One journey on a row: `when` (Sun 14), where and when it starts and ends (`plus`: +1 for a later day), its legs as a
 * bar, and a summary under the bar: `length` in bold, then `text`, then `warn` in amber (a short change).
 * Without a `length` there is no summary.
 */
export type Journey = {
  when?: string;
  from: { time: string; place: string };
  to: { time: string; place: string; plus?: string };
  bar: LegBar[];
  length?: string;
  /** Plain words right after the bold length (in all). */
  lengthWords?: string;
  text?: string;
  warn?: string;
  /** The ends are places with no times (a train the Person entered): their names in `time`, `place` left empty. */
  places?: boolean;
};

/**
 * One leg of a journey bar: a walk (dotted) or a ride with its line's short name in its colours; a ride with no `line`
 * is drawn in the kit's ink (a flight).
 */
export type LegBar = {
  minutes: number;
  walk?: boolean;
  label?: string;
  line?: LineColour;
  /** A leg by train, bus or ferry the Person entered: soft grey, with its icon before the label. */
  soft?: boolean;
  icon?: string;
  /** Words under the piece: how long a flight flies (bold), or how long a wait is (in a pill, amber when `long`). */
  note?: string;
  long?: boolean;
};

/**
 * One line of a timeline (Transport): a stop with a dot, a stop passed on the way (a small dot), the ride between two
 * stops (its line's badge), or a walk. `up` and `down` are the line above and below the dot: a line's colour, `walk`
 * for dots, or none at the ends.
 */
export type TimelineItem =
  | {
      kind: "stop";
      time: string;
      /** A later day than the first stop's: +1, as on a ticket. */
      plus?: string;
      name: string;
      detail?: string;
      /** `ink`: the kit's own ink, for a ride with no line colour (a flight). */
      up?: LineColour | "walk" | "ink";
      down?: LineColour | "walk" | "ink";
      /** A stop the ride passes on the way: a small dot in the line's colour, the name in grey. */
      small?: boolean;
      /** A small stop still ahead after the Person's own: its name in black, not grey. */
      ahead?: boolean;
      /** Where the vehicle is now: a filled dot with a halo. */
      here?: boolean;
      tag?: Tag;
    }
  /**
   * `detail`: grey words after the title (2h 10m · Airbus A320); `by` a grey line under it (operated by); `sub` a grey
   * line under the title alone (4 stops · 11 min).
   */
  | {
      kind: "ride";
      line: LineColour | "ink";
      label: string;
      title: string;
      tag?: Tag;
      detail?: string;
      by?: string;
      sub?: string;
      /** How long it takes, bold at the right (4h 30m flight). */
      length?: string;
    }
  /**
   * `icon`: in place of the walker (a clock, for a change of planes). `box`: the text bold in a soft box, with `detail`
   * under it, amber when `long` (a wait between flights).
   */
  | { kind: "walk"; text: string; icon?: string; tag?: Tag; box?: boolean; detail?: string; long?: boolean };

/** A line's badge: its short name in its own colours (the 2 of tram 2). */
export type LineMark = { label: string; line: LineColour };

/**
 * One way out of a station (Transport): its heading, "Track" with the track's number in a box as `mark` ("Next stop
 * Uilenstede" where there are no platforms; `lead` puts the box first: "C Next stop A.J. Ernststraat"), and each line
 * that leaves that way.
 */
export type StopDirection = {
  title: string;
  mark?: string;
  lead?: boolean;
  departures: {
    mark: LineMark;
    to: string;
    /** The big figure: minutes to go (`unit` "min") when live, the clock time from a timetable. */
    when: string;
    unit?: string;
    /** The times after it: "11, 21", or clock times. */
    after?: string;
    /** In the warning colour under where it goes: "2 min late". */
    late?: string;
    cancelled?: boolean;
    /** A window on the page (`#dep-0`). */
    href?: string;
  }[];
};

/**
 * A station (Transport): its sign (an icon, its name), a tab per kind of transport when it has more than one (Train,
 * Metro), each live or from the timetable, and under it a column per direction. `id` tells it from others on the page. The Hub folds what doesn't fit at a glance.
 */
export type StationPart = {
  kind: "station";
  id: string;
  name: string;
  icon: string;
  kinds: { label: string; live: boolean; directions: StopDirection[] }[];
  empty?: string;
};

/**
 * A journey (Transport): from and to, the start and end times, how long, a bar of its legs, and a line per ride with
 * its direction. `big` is the head of a chat card; otherwise a route on the page, named and opening `href`.
 */
export type JourneyPart = {
  kind: "journey";
  name?: string;
  places?: [string, string];
  start: string;
  end: string;
  duration: string;
  note?: string;
  legs: LegBar[];
  rides?: { mark: LineMark; title: string; to: string; note?: string }[];
  href?: string;
  big?: boolean;
};

/** A journey or a line's stops, top to bottom, with dots and a coloured line between them (Transport). */
export type TimelinePart = {
  kind: "timeline";
  label: string;
  /** A heading over it: bold words, then grey ones (Out, Sun 14 March). */
  heading?: { title: string; note?: string };
  /** A line above the timeline: the line's badge and a bold text (7 min · then 19 and 31 min). */
  head?: { line: LineColour; label: string; text: string };
  items: TimelineItem[];
};
