import type { NewPage } from "@roosterhill/connector";
import { mainPage } from "./main-page";
import { journeyPage } from "./plan/journey-page";
import type { Tools } from "./plan/plans";
import { waysPage } from "./plan/ways-page";
import { type Kept, readKept } from "./read";

/** From and To as the plan has them, for the pages about it: on the main page others may have been picked since. */
function asPlanned(k: Kept): Kept {
  const { plan, draft } = k;
  if (!plan?.fromPlace || !plan.toPlace) return { ...k, plan: null };
  const end = (now: typeof draft.from, name: string, place: string) =>
    now?.place === place ? now : { name, place };
  return {
    ...k,
    draft: {
      from: end(draft.from, plan.from, plan.fromPlace),
      to: end(draft.to, plan.to, plan.toPlace),
      when: plan.when,
      ...(plan.time ? { time: plan.time } : {}),
      ...(plan.day ? { day: plan.day } : {}),
    },
  };
}

/**
 * Transport's pages in the new look, by their part of the address: all ways (`ways`), one of them (`way-0`), or the page
 * itself, also for a way of a plan that is gone. Null for an address that isn't there.
 */
export async function newPage(tools: Tools, sub?: string): Promise<NewPage | null> {
  const way = /^way-(\d{1,2})$/.exec(sub ?? "")?.[1];
  if (sub !== undefined && sub !== "ways" && way === undefined) return null;
  const k = await readKept(tools.store, tools.now);
  if (sub === undefined) return mainPage(k, tools);
  const mine = asPlanned(k);
  if (way !== undefined) return (await journeyPage(mine, Number(way), tools)) ?? mainPage(k, tools);
  // With no journeys, the clock there is the stop's own.
  const empty = mine.plan?.journeys.length === 0;
  const tz = empty
    ? await tools.planner.timeZone(mine.plan?.fromPlace ?? "").catch(() => undefined)
    : undefined;
  return waysPage(mine, tools.now, tz) ?? mainPage(k, tools);
}
