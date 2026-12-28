// What a new Transport page is made of: what the Person keeps and set, in one question to their store.
import {
  type Board,
  type Checked,
  type Draft,
  type End,
  type Following,
  type Found,
  type LastPlan,
  type Run,
  TRAVEL,
  type Travel,
} from "../data";
import { AHEAD_FIRST, type Kind } from "../follow/notices";
import { inCountry, parse } from "../load";
import type { Memo, SavedDestination, SavedStop, TransportStore } from "../store";
import { isHere } from "../words/written";

export type Store = DurableObjectStub<TransportStore>;

/** How long a station, a vehicle or the disruptions that were looked at stay in their window. */
const LOOKED_MS = 15 * 60_000;
/** How long From, To and when stay on the page: after that one starts from where one is again. */
const CHOSEN_MS = 60 * 60_000;

export type Kept = {
  country: string | null;
  recent: string[];
  stops: SavedStop[];
  destinations: SavedDestination[];
  travel: Travel;
  /** They changed something of it. */
  travels: boolean;
  quiet: Kind[];
  /** How many minutes before a ride leaves they are told. */
  ahead: number;
  used: End[];
  /** The countries whose times were live when they were last looked at. */
  live: Record<string, boolean>;
  auto: boolean;
  /** From, To and when as last chosen or planned. */
  draft: Draft;
  /** The same as the page itself has it: for an hour, and with no From when that was where the Person was. */
  open: Draft;
  plan: LastPlan | null;
  found: Found | null;
  follow: Following | null;
  board: Board | null;
  run: Run | null;
  checked: Checked | null;
};

/** From, To and when as they were chosen within the hour. */
export const freshOf = (draft: Draft, now: Date): Draft =>
  now.getTime() - (draft.asked ?? 0) < CHOSEN_MS ? draft : { when: "0" };

function openOf(draft: Draft, now: Date): Draft {
  const { from, ...rest } = freshOf(draft, now);
  return { ...rest, ...(from && !from.here && !isHere(from.name) ? { from } : {}) };
}

export async function readKept(store: Store, now = new Date()): Promise<Kept> {
  const { country, recent, stops, destinations, memos } = await store.kept();
  const memo = <T>(key: Memo) => parse<T>(memos[key] ?? null);
  const here = <T extends { country?: string }>(made: T | null) =>
    made?.country && country && made.country !== country ? null : made;
  const lately = <T extends { asked: number }>(looked: T | null) =>
    looked && now.getTime() - looked.asked < LOOKED_MS ? looked : null;
  const plan = here(memo<LastPlan>("plan"));
  const travel = memo<Travel>("travel");
  const draft = here(memo<Draft & { country?: string }>("draft")) ?? { when: "0" };
  return {
    country,
    recent,
    stops: stops.filter((s) => inCountry(s, country, recent)),
    destinations: destinations.filter((d) =>
      inCountry({ country: d.country, id: d.to.place }, country, recent),
    ),
    travel: travel ?? TRAVEL,
    travels: travel !== null,
    quiet: memo<Kind[]>("quiet") ?? [],
    ahead: memo<number>("ahead") ?? AHEAD_FIRST,
    used: memo<End[]>("used") ?? [],
    live: memo<Record<string, boolean>>("live") ?? {},
    auto: memo<boolean>("auto") ?? false,
    draft,
    open: openOf(draft, now),
    plan,
    found: here(memo<Found>("found")),
    follow: here(memo<Following>("follow")),
    board: lately(memo<Board>("board")),
    run: lately(memo<Run>("run")),
    checked: lately(here(memo<Checked & { country?: string }>("disruptions"))),
  };
}

/** From, To and when, as the page has them now. */
export const planned = (k: Kept) =>
  k.plan !== null && k.plan.fromPlace === k.draft.from?.place && k.plan.toPlace === k.draft.to?.place;
