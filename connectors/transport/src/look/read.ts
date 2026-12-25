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
import type { Kind } from "../follow/notices";
import { inCountry, parse } from "../load";
import type { Memo, SavedRoute, SavedStop, TransportStore } from "../store";

export type Store = DurableObjectStub<TransportStore>;

/** How long a station, a vehicle or the disruptions that were looked at stay in their window. */
const LOOKED_MS = 15 * 60_000;

export type Kept = {
  country: string | null;
  recent: string[];
  stops: SavedStop[];
  routes: SavedRoute[];
  travel: Travel;
  /** They changed something of it. */
  travels: boolean;
  quiet: Kind[];
  used: End[];
  /** The countries whose times were live when they were last looked at. */
  live: Record<string, boolean>;
  auto: boolean;
  draft: Draft;
  plan: LastPlan | null;
  found: Found | null;
  follow: Following | null;
  board: Board | null;
  run: Run | null;
  checked: Checked | null;
};

export async function readKept(store: Store, now = new Date()): Promise<Kept> {
  const { country, recent, stops, routes, memos } = await store.kept();
  const memo = <T>(key: Memo) => parse<T>(memos[key] ?? null);
  const here = <T extends { country?: string }>(made: T | null) =>
    made?.country && country && made.country !== country ? null : made;
  const lately = <T extends { asked: number }>(looked: T | null) =>
    looked && now.getTime() - looked.asked < LOOKED_MS ? looked : null;
  const plan = here(memo<LastPlan>("plan"));
  const travel = memo<Travel>("travel");
  return {
    country,
    recent,
    stops: stops.filter((s) => inCountry(s, country, recent)),
    routes: routes.filter((r) => inCountry({ country: r.country, id: r.from.place }, country, recent)),
    travel: travel ?? TRAVEL,
    travels: travel !== null,
    quiet: memo<Kind[]>("quiet") ?? [],
    used: memo<End[]>("used") ?? [],
    live: memo<Record<string, boolean>>("live") ?? {},
    auto: memo<boolean>("auto") ?? false,
    draft: here(memo<Draft & { country?: string }>("draft")) ?? { when: "0" },
    plan,
    found: here(memo<Found>("found")),
    follow: here(memo<Following>("follow")),
    board: lately(memo<Board>("board")),
    run: lately(memo<Run>("run")),
    checked: lately(here(memo<Checked & { country?: string }>("checked"))),
  };
}

/** From, To and when, as the page has them now. */
export const planned = (k: Kept) =>
  k.plan !== null && k.plan.fromPlace === k.draft.from?.place && k.plan.toPlace === k.draft.to?.place;
