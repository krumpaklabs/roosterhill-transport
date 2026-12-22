// What the Transport page is drawn from (load.ts gathers it).

import type { Journey } from "./legs";
import type { NextOnes } from "./next-one";
import type { Told } from "./notices";
import type { Leaving } from "./station";
import type { SavedRoute, SavedStop } from "./store";
import type { Stop } from "./transitous";

/** One line leaving a kept stop, the stop it was kept as, and the next vehicle's whole run when it leaves soon. */
export type Soon = Leaving & { stop: SavedStop; tz?: string | undefined; trip?: Journey | undefined };

/** One kept route and the journey to take now (none when the planner found none or failed). */
export type RouteNow = { route: SavedRoute; journey?: Journey | undefined };

/** The last plan made on the page, shown in the Journeys window. */
export type LastPlan = {
  from: string;
  to: string;
  /** The country it was made in. */
  country?: string;
  /** The stops' ids, so planning again from the bar asks for the same stops. */
  fromId?: string;
  toId?: string;
  /** "0" for now, or "leave" or "arrive" at `time`. */
  when: string;
  time?: string;
  journeys: Journey[];
};

/** Notifications while following: on for any phone or off, and the key a browser subscribes with. */
export type Notifying = { on: boolean; key: string };

/** The journey the Person follows, as it was planned, and the step they are at (follow.ts). */
export type Following = {
  /** Its start, end and place in the plan: tells it from another one. */
  key: string;
  journey: Journey;
  /** The same journey with the times its vehicles had when the page was last drawn. */
  ran?: Journey | undefined;
  /** The ways on after the rides to get on, should one be missed. */
  next?: NextOnes[] | undefined;
  /** The country it was planned in. */
  country?: string;
  step: number;
  /** Its last step. */
  last: number;
  /** When they got to that step (ms). */
  at: number;
  /** What its notifications have said (notices.ts). */
  told?: Told | undefined;
};

/** A search in the Add a stop window, kept until the next one so the window shows it after the page reloads. */
export type Found = {
  q: string;
  /** The country it looked in. */
  country?: string;
  stops: Stop[];
  /** The stop picked from the suggestions as the Person typed: ticked already. */
  picked?: string;
};

export type PageData = {
  country: string | null;
  recent: string[];
  stops: SavedStop[];
  soon: Soon[];
  routes: RouteNow[];
  /** The last search in the Add a stop window: what was typed and the stops it found. */
  found: Found | null;
  plan: LastPlan | null;
  /** The journey followed, with its times as they are now. */
  follow: Following | null;
  notify?: Notifying | undefined;
  /** Set when the planner couldn't be reached, so the page says so once. */
  down: boolean;
  now: Date;
};
