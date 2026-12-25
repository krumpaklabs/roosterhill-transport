// What a Connector puts on the Hub's own pages beside Home (docs/parts.md, "On Settings"): its rows in Settings, what it
// can tell the Person, and what it told them lately. A form here posts to its `act`, and Settings shows again.

import type { Caller, ConnectorWithNotice, Notice } from "./index";
import type { DrawnWindow, Piece } from "./look";

/**
 * Quiet hours, as minutes of the day in the Person's own time; it may go past midnight. `all`:
 * also for what otherwise still comes through (a journey they follow, check-in, a rest that ends).
 */
export type Quiet = { from: number; to: number; all?: boolean };

/** Something the Person was told, and when (ms). */
export type News = Notice & { at: number };

export type Settings = {
  /** Its rows behind Settings' More: "Home airport", "Months start on". */
  more?: { title: string; note?: string; icon: string; href: string }[];
  /** Its row in What to be told, with its switch or the window it opens, and whether it is on. */
  tell?: { row: Piece; on: boolean };
  /** The windows those open. Each id starts with the Connector's own and a dash: `bank-months`. */
  windows?: DrawnWindow[];
};

/** Optional: a Connector with something of its own on Settings. */
export interface ConnectorWithSettings extends ConnectorWithNotice {
  settings(caller: Caller): Settings | Promise<Settings>;
}

/** Optional: a Connector that tells the Person things worth reading again later, for the bell on every page. */
export interface ConnectorWithNews extends ConnectorWithNotice {
  /** The last week's, the newest first. */
  news(caller: Caller): News[] | Promise<News[]>;
  /** The hours in which their phones stay silent; null for none. */
  quiet(caller: Caller, hours: Quiet | null): void | Promise<void>;
}
