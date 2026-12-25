// What a Connector told the Person lately, for the bell, and the hours in which it stays silent (docs/parts.md, "On Home and behind the bell").

import type { Caller, ConnectorWithNotice, Notice } from "./index";

/**
 * Quiet hours, as minutes of the day in the Person's own time; it may go past midnight. `all`:
 * also for what otherwise still comes through (a journey they follow, check-in, a rest that ends).
 */
export type Quiet = { from: number; to: number; all?: boolean };

/** Something the Person was told, and when (ms). */
export type News = Notice & { at: number };

/** Optional: a Connector that tells the Person things worth reading again later, for the bell on every page. */
export interface ConnectorWithNews extends ConnectorWithNotice {
  /** The last week's, the newest first. */
  news(caller: Caller): News[] | Promise<News[]>;
  /** The hours in which their phones stay silent; null for none. */
  quiet(caller: Caller, hours: Quiet | null): void | Promise<void>;
}
