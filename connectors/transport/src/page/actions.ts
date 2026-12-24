import type { ActionResult } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import { readPushSubscription } from "@roosterhill/connector/push";
import { countryCode } from "../countries";
import type { Following, Found, LastPlan } from "../data";
import { over, stepsOf } from "../follow/follow";
import { journeyKey } from "../journeys/journeys";
import { resolvePlace } from "../journeys/places";
import { inCountry, MAX_STOPS, parse } from "../load";
import { clockToday } from "../services/clock";
import type { NsPrices } from "../services/ns";
import { type Transitous, TransitousError } from "../services/transitous";
import type { SavedStop, TransportStore } from "../store";
import { shortName } from "../words";

// The Transport page's buttons.

type Store = DurableObjectStub<TransportStore>;

const PAGE = "/c/transport";

/** A picked stop id as Transitous gave it (nl-OpenOV_stoparea:123): no spaces, and short. */
const STOP_ID = /^[^\s]{3,200}$/;

const isStopId = (place: string) => STOP_ID.test(place);

/** A From or To field: the stop picked from the suggestions when there is one, else the stop the text names. */
async function placeOf(
  planner: Transitous,
  fields: Record<string, string>,
  name: string,
  label: string,
  country: string | undefined,
  kept: SavedStop[],
) {
  const text = field(fields, name, label);
  const id = fields[`${name}Id`]?.trim();
  if (id && STOP_ID.test(id)) return { name: text, place: id };
  return resolvePlace(planner, text, country, kept);
}

/**
 * When to plan for: now, or leaving From at or arriving at To by a clock time, read on that stop's own clock (else the
 * other stop's). A time more than an hour gone is tomorrow's, as is one on a `day` that is gone.
 */
export async function whenFrom(
  planner: Transitous,
  fields: { when?: string; time?: string; day?: string },
  now: Date,
  places: { from: string; to: string },
) {
  const { when, time = "", day = "" } = fields;
  if (when !== "leave" && when !== "arrive") return { when: "0", at: now, arriveBy: false, tz: undefined };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new ArgError("Choose a time.");
  const arriveBy = when === "arrive";
  const [place, other] = arriveBy ? [places.to, places.from] : [places.from, places.to];
  const clock = (p: string) => planner.timeZone(p).catch(() => undefined);
  const tz = (await clock(place)) ?? (await clock(other));
  // A guess would plan for another hour without a word.
  if (!tz) throw new ArgError("The time there can't be looked up right now. Try again in a moment.");
  // Noon there is that day everywhere but on a few islands.
  const picked = /^\d{4}-\d{2}-\d{2}$/.test(day) && clockToday(time, tz, new Date(`${day}T12:00:00Z`));
  if (picked && now.getTime() - picked.getTime() <= 3_600_000)
    return { when, time, at: picked, arriveBy, tz };
  const today = clockToday(time, tz, now);
  const gone = now.getTime() - today.getTime() > 3_600_000;
  const at = gone ? clockToday(time, tz, new Date(now.getTime() + 86_400_000)) : today;
  return { when, time, at, arriveBy, tz };
}

export function field(fields: Record<string, string>, name: string, label: string): string {
  const value = (fields[name] ?? "").trim();
  if (!value) throw new ArgError(`${label} is empty.`);
  if (value.length > 100) throw new ArgError(`${label} is too long.`);
  return value;
}

/** A button on the Transport page. Anything it couldn't do comes back as a line on the page. */
export async function act(
  store: Store,
  planner: Transitous,
  action: string,
  fields: Record<string, string>,
  now = new Date(),
  prices?: NsPrices,
): Promise<ActionResult> {
  try {
    switch (action) {
      case "country": {
        const code = countryCode(fields.country ?? "");
        if (!code) throw new ArgError("Choose a country from the list.");
        await store.setCountry(code);
        return { redirect: PAGE };
      }
      case "find-stop": {
        const q = field(fields, "q", "Stop or station");
        const country = (await store.country()) ?? undefined;
        const stops = await planner.stops(q, { country });
        // A stop picked from the suggestions comes first and ticked, even when the search ranks it lower.
        const picked = stops.find((s) => s.id === fields.qId);
        const found: Found = {
          q,
          ...(country ? { country } : {}),
          stops: picked ? [picked, ...stops.filter((s) => s !== picked)].slice(0, 8) : stops.slice(0, 8),
          ...(picked ? { picked: picked.id } : {}),
        };
        await store.setMemo("found", JSON.stringify(found));
        return { redirect: `${PAGE}#add-stop` };
      }
      case "add-stops": {
        // Only stops the last search found, so the page never keeps an id or a name the Person didn't see.
        const last = parse<Found>(await store.memo("found"));
        const ids = (fields.ids ?? "").split("\n").filter(Boolean);
        const [kept, country, recent] = await Promise.all([
          store.stops(),
          store.country(),
          store.recentCountries(),
        ]);
        const found = last && (last.country ?? null) === country ? last.stops : [];
        const picked = found.filter((s) => ids.includes(s.id));
        if (picked.length === 0)
          throw new ArgError(ids.length ? "Search for the stop again." : "Tick a stop to add.");
        const adding = picked.filter((s) => !kept.some((k) => k.id === s.id));
        const here = kept.filter((k) => inCountry({ country: k.country, id: k.id }, country, recent));
        if (here.length + adding.length > MAX_STOPS)
          throw new ArgError(`Up to ${MAX_STOPS} stops show here. Remove one to add another.`);
        for (const stop of adding)
          await store.saveStop({
            id: stop.id,
            name: stop.name,
            lat: stop.lat,
            lon: stop.lon,
            country: stop.country ?? country ?? undefined,
          });
        const names = adding.map((s) => shortName(s.name));
        const text = names.length === 1 ? `${names[0]} added.` : `${names.length} stops added.`;
        return { notice: { kind: "ok", text }, redirect: `${PAGE}#add-stop` };
      }
      case "remove-stop": {
        await store.removeStop(fields.id ?? "");
        return {
          notice: { kind: "ok", text: "Stop removed." },
          redirect: fields.back === "add-stop" ? `${PAGE}#add-stop` : PAGE,
        };
      }
      case "save-route": {
        const name = field(fields, "name", "Name");
        const [country, kept] = await Promise.all([store.country(), store.stops()]);
        const code = country ?? undefined;
        const from = await placeOf(planner, fields, "from", "From", code, kept);
        const to = await placeOf(planner, fields, "to", "To", code, kept);
        await store.saveRoute({ name, from, to, ...(code ? { country: code } : {}) });
        return { notice: { kind: "ok", text: `${name} kept.` }, redirect: PAGE };
      }
      case "remove-route": {
        await store.removeRoute(fields.name ?? "", await store.country());
        return { notice: { kind: "ok", text: "Route removed." }, redirect: PAGE };
      }
      case "plan": {
        const [country, kept] = await Promise.all([store.country(), store.stops()]);
        const code = country ?? undefined;
        const from = await placeOf(planner, fields, "from", "From", code, kept);
        const to = await placeOf(planner, fields, "to", "To", code, kept);
        const { when, at, arriveBy, time } = await whenFrom(planner, fields, now, {
          from: from.place,
          to: to.place,
        });
        const journeys = await planner.plan(from.place, to.place, { at, arriveBy });
        if (prices) await prices.price(journeys).catch(() => undefined);
        const plan: LastPlan = {
          from: from.name,
          to: to.name,
          ...(code ? { country: code } : {}),
          ...(isStopId(from.place) ? { fromId: from.place } : {}),
          ...(isStopId(to.place) ? { toId: to.place } : {}),
          when,
          ...(time ? { time } : {}),
          journeys,
        };
        await store.setMemo("plan", JSON.stringify(plan));
        return { redirect: `${PAGE}#journeys` };
      }
      case "follow": {
        const plan = parse<LastPlan>(await store.memo("plan"));
        const journey = plan?.journeys.find((j, i) => journeyKey(j, i) === fields.key);
        if (!plan || !journey || over({ journey }, now)) throw new ArgError("Plan the journey again.");
        const following: Following = {
          key: fields.key ?? "",
          journey,
          ...(plan.country ? { country: plan.country } : {}),
          step: 0,
          last: stepsOf(journey).length - 1,
          at: now.getTime(),
        };
        await store.follow(following);
        return { redirect: PAGE };
      }
      case "follow-step": {
        const at = Math.min(Number(fields.at) || now.getTime(), now.getTime());
        await store.followStep(fields.key ?? "", Number(fields.step), at);
        return { redirect: PAGE };
      }
      case "follow-notify": {
        // Turned on by the subscription itself (push-subscribe). Off is for the phone it was pressed on.
        await store.stopNotifying(fields.endpoint);
        return { redirect: PAGE };
      }
      case "push-subscribe": {
        // Only a browser's own push service: the store calls this address while a journey is followed.
        const sub = readPushSubscription(fields);
        if (!sub) throw new ArgError("This browser can't get notifications.");
        await store.addPushSubscription(sub);
        return { redirect: PAGE };
      }
      case "follow-stop": {
        await store.stopFollowing(fields.key ?? "");
        return { redirect: PAGE };
      }
      default:
        return { notice: { kind: "error", text: "That button isn't known." } };
    }
  } catch (error) {
    if (error instanceof ArgError || error instanceof TransitousError)
      return { notice: { kind: "error", text: error.message } };
    if (error instanceof TypeError)
      return { notice: { kind: "error", text: "The journey planner can't be reached right now." } };
    throw error;
  }
}
