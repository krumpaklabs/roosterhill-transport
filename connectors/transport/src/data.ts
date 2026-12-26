// What the Transport page is drawn from (load.ts gathers it).

import type { NextOnes } from "./follow/next-one";
import type { Told } from "./follow/notices";
import type { Journey, Note, Spot } from "./journeys/legs";
import type { Departure, Leaves, Stop } from "./services/transitous";
import type { Leaving } from "./stations/station";
import type { SavedDestination, SavedStop } from "./store";

/** One line leaving a kept stop, the stop it was kept as, and the next vehicle's whole run when it leaves soon. */
export type Soon = Leaving & { stop: SavedStop; tz?: string | undefined; trip?: Journey | undefined };

/** A kept stop and what leaves from it. */
export type StopBoard = Omit<Leaves, "stop"> & { stop: SavedStop; next?: Departure | undefined };

/** A destination and the journey there now (none when the planner found none or failed). */
export type WayThere = {
  to: SavedDestination;
  journey?: Journey | undefined;
  /** All the planner found, that one too. */
  all?: Journey[];
};

/** An operator's notice, and the destinations it is on the way to. */
export type WayNotice = Note & { names: string[]; tz?: string | undefined };

/** The last plan made on the page, shown in the Journeys window. */
export type LastPlan = {
  /** A day other than today, in "leave" or "arrive" (2026-12-25). */
  day?: string;
  /** Where the journeys before and after these are, as the planner names it. */
  earlier?: string | undefined;
  later?: string | undefined;
  /** When there is no way at this time: when the first one after it leaves. */
  first?: string | undefined;
  from: string;
  to: string;
  /** From is where the Person was, whatever it is called: it goes by itself. */
  here?: true;
  /** The country it was made in. */
  country?: string;
  /** The stops' ids, so planning again from the bar asks for the same stops. */
  fromId?: string;
  toId?: string;
  /** The places as the planner was asked (a stop's id, or "lat,lon"), where the pages made it. */
  fromPlace?: string;
  toPlace?: string;
  /** "0" for now, or "leave" or "arrive" at `time`. */
  when: string;
  time?: string;
  journeys: Journey[];
};

/** What went on along the way to the destinations when the Person asked (Disruptions), each by its name. */
export type Checked = {
  asked: number;
  notices: WayNotice[];
  /** A ride that is cancelled or very late. */
  trouble: { name: string; title: string }[];
  /** Minutes late. */
  late: Record<string, number>;
};

/** Notifications while following: on for any phone or off, and the key a browser subscribes with. */
export type Notifying = { on: boolean; key: string };

/** The journey the Person follows, as it was planned, and the step they are at (follow.ts). */
export type Following = {
  /** Its first step is leaving for the stop, before the rides' own (rides.ts): a journey that starts with a walk. */
  lead?: boolean;
  /** Where it starts, in the Person's own words. */
  start?: string;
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

/** A search in the Add a stop window, kept until the next one so the window shows it after the page is drawn again. */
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
  /** All that leaves from each kept stop in the next hour, or else the first after it. */
  boards: StopBoard[];
  plan: LastPlan | null;
  /** The journey followed, with its times as they are now. */
  follow: Following | null;
  notify?: Notifying | undefined;
  /** Set when the planner couldn't be reached, so the page says so once. */
  down: boolean;
  now: Date;
};

/** The kinds of transport a Person can leave out of their journeys. */
export type TravelKind = "train" | "metro" | "bus" | "ferry";

/** How the Person travels: what every plan goes by. */
export type Travel = {
  /** The kinds they don't take. */
  off: TravelKind[];
  /** Minutes on foot to the first stop, and from the last one. */
  walk: number;
  changes: number;
  /** Minutes more than needed for a change. */
  extra: number;
  stepFree: boolean;
};

/** As a Person who changed nothing travels: as the planner does by itself, with no more changes than anyone wants. */
export const TRAVEL: Travel = { off: [], walk: 15, changes: 5, extra: 0, stepFree: false };

/** A place to plan from or to: a stop's id, or "lat,lon". `detail`: what it is, as the search said when it was picked ("Utrecht, Train, bus"). `here`: where the Person was at that tap. */
export type End = {
  name: string;
  place: string;
  at?: Spot | undefined;
  detail?: string | undefined;
  here?: true;
};

/** From, To and when as the page has them, planned or not; `asked`: when they were chosen (ms). */
export type Draft = { from?: End; to?: End; when: string; day?: string; time?: string; asked?: number };

/** A station looked at: one tapped on the map or close by, or a kept one at another time (All departures). */
export type Board = {
  id: string;
  name: string;
  at?: Spot | undefined;
  from?: string | undefined;
  asked: number;
};

/** One vehicle looked at from All departures: what it is, and the stop it was looked at from. */
export type Run = {
  trip: string;
  /** The stop's id, and the name of the part of it the vehicle calls at. */
  stop: string;
  name: string;
  time: string;
  line: string;
  headsign?: string | undefined;
  asked: number;
};
