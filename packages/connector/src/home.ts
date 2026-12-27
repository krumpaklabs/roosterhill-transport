// What a Connector tells Home (docs/parts.md, "On Home"): its lines for today and tomorrow, what needs the
// Person, how their week went, and the panels they put on Home. The Hub puts all Connectors' together and draws them; a
// button here posts to the Connector's own `act`, and Home shows again.

import type { Caller, Connector } from "./index";
import type { DrawnWindow, Inside, Piece } from "./look";

export type DayPart = "morning" | "afternoon" | "evening";

/** One thing of a day: at a time (`08:12`), or in a part of the day when it has none. */
export type HomeLine = {
  /** "08:12" in the Person's own time, or the part of the day. */
  at: string | DayPart;
  title: string;
  note?: string;
  icon: string;
  /** It is done or over: grey, with a check. */
  past?: boolean;
  /** Its one control: a tick, a button. */
  end?: Piece;
  href?: string;
};

/** Something that waits for the Person: a bank to renew, a budget gone over. */
export type HomeNeed = {
  title: string;
  note?: string;
  icon: string;
  tone?: "bad";
  end?: Piece;
  href?: string;
  /** It can't wait: before all others. */
  first?: boolean;
};

/** A Connector's part of Your week: its number at the top, and a row that opens its page. */
export type HomeWeek = {
  figure?: { value: string; label: string };
  /** The same in a few words, for the line behind More: "2 of 3 workouts". */
  says?: string;
  rows?: { title: string; note?: string; icon: string; href: string }[];
};

/** What a Person can put on Home besides what the Hub makes there itself. */
export type HomePanel = "journey" | "packing" | "news" | "lights" | "safe" | "list" | "sports";

export type HomeAsk = {
  /** The panels wanted, of those the Connector has. */
  panels: HomePanel[];
  /** The Monday of the week to look back on. */
  week: string;
  /** The PIN locks it on this device: only what needs the Person whatever their money does (ConnectorWithPin). */
  closed?: boolean;
  /** Their Agent asks how the day looks: no amount of their own money in the answer, since nobody asked for one. */
  spoken?: boolean;
};

export type HomeAnswer = {
  /** Something that is going on right now, above all panels and there whatever they switched off. Left out when nothing is. */
  going?: Inside;
  today?: HomeLine[];
  tomorrow?: HomeLine[];
  needs?: HomeNeed[];
  week?: HomeWeek;
  /** What is on each panel; one with nothing to show is left out. */
  panels?: Partial<Record<HomePanel, Inside>>;
  /** Windows its lines and panels open. Each id starts with the Connector's own and a dash: `tv-send`. */
  windows?: DrawnWindow[];
  /** The first thing to do here, for a day with nothing in it: "Plan meals". */
  begin?: { label: string; href: string };
};

/** Optional: a Connector with something to say on Home. Asked each time Home opens, so it must be quick. */
export interface ConnectorWithHome extends Connector {
  home(caller: Caller, ask: HomeAsk): HomeAnswer | Promise<HomeAnswer>;
}
