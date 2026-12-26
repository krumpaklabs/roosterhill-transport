// What the Person keeps: their stops and what shows of each, and their routes.
import type { ActionResult } from "@roosterhill/connector";
import { ArgError } from "@roosterhill/connector/args";
import type { Found } from "../../data";
import { resolvePlace } from "../../journeys/places";
import { inCountry, MAX_STOPS, MOST_ROUTES } from "../../load";
import { KINDS } from "../../stations/lines";
import type { SavedStop, Shown } from "../../store";
import { many, say } from "../../words/words";
import { shortName } from "../../words/written";
import { PAGE } from "../bits";
import { type Doing, stopIn } from "../doing";
import { field } from "../fields";
import type { Tools } from "../plan/plans";
import { readKept } from "../read";

const lines = (value: string | undefined) => (value ?? "").split("\n").filter(Boolean).slice(0, 60);
const ok = (text: string, redirect = PAGE, undo?: string): ActionResult => ({
  notice: { kind: "ok", text, ...(undo ? { undo } : {}) },
  redirect,
});
/** The last thing deleted, for its Undo. */
const lastGone = async ({ store }: Tools) => (await store.recentlyDeleted())[0]?.id;

async function theirs(
  tools: Tools,
  id: string | undefined,
): Promise<{ stop: SavedStop; stops: SavedStop[]; i: number }> {
  const { stops } = await readKept(tools.store, tools.now);
  const i = stops.findIndex((s) => s.id === id);
  const stop = stops[i];
  if (!stop) throw new ArgError(say("That stop is gone."));
  return { stop, stops, i };
}

const full = () =>
  many(
    MAX_STOPS,
    "Up to {n} stop shows here. Remove one to add another.",
    "Up to {n} stops show here. Remove one to add another.",
  );

/** Keeps stops, up to as many as show. */
async function add(tools: Tools, picked: Omit<SavedStop, "show">[]) {
  const { stops, country, recent } = await readKept(tools.store, tools.now);
  const fresh = picked.filter((s) => !stops.some((k) => k.id === s.id));
  if (stops.length + fresh.length > MAX_STOPS) throw new ArgError(full());
  for (const s of fresh)
    if ((await tools.store.saveStop({ ...s, country: s.country ?? country ?? undefined })) === "full")
      throw new ArgError(full());
  const hidden = fresh.find((s) => !inCountry({ country: s.country, id: s.id }, country, recent));
  const names = fresh.map((s) => shortName(s.name));
  const text =
    names.length === 1
      ? say("{name} added.", { name: names[0] ?? "" })
      : names.length
        ? many(names.length, "{n} stop added.", "{n} stops added.")
        : say("Added already.");
  return ok(hidden ? `${text} ${say("It shows in its own country.")}` : text);
}

export const saveActions: Record<string, Doing> = {
  /** Searches as the Person types; what is found shows in the same window. */
  "stop-find": async ({ store, planner }, { q = "" }) => {
    const text = q.trim().slice(0, 100);
    const country = await store.country();
    const stops =
      text.length < 2 ? [] : (await planner.stops(text, { country: country ?? undefined })).slice(0, 8);
    const found: Found = { q: text, ...(country ? { country } : {}), stops };
    await store.setMemo("found", JSON.stringify(found));
    return { redirect: `${PAGE}#add-stop` };
  },

  /** Those ticked: only stops the last search found, so nothing is kept that the Person didn't see. */
  "stops-add": async (tools, fields) => {
    const { found } = await readKept(tools.store, tools.now);
    const ids = lines(fields.ids);
    if (!ids.length) throw new ArgError(say("Tick a stop to add."));
    const picked = (found?.stops ?? []).filter((s) => ids.includes(s.id));
    if (!picked.length) throw new ArgError(say("Search for the stop again."));
    return add(
      tools,
      picked.map(({ id, name, lat, lon, country }) => ({ id, name, lat, lon, country })),
    );
  },

  /** One found on the map or close by. */
  "stop-add": async (tools, fields) => {
    const { id, name, at } = stopIn(fields);
    if (!at) throw new ArgError(say("Search for the stop again."));
    const done = await add(tools, [{ id, name, ...at }]);
    return fields.stay ? { ...done, redirect: `${PAGE}#add-stop` } : done;
  },

  "stop-remove": async (tools, fields) => {
    const { stop } = await theirs(tools, fields.id);
    await tools.store.removeStop(stop.id);
    return ok(
      say("Stop removed."),
      fields.back === "add-stop" ? `${PAGE}#add-stop` : PAGE,
      await lastGone(tools),
    );
  },

  "stop-name": async (tools, fields) => {
    const { stop } = await theirs(tools, fields.id);
    const name = field(fields, "name", say("Name"));
    await tools.store.changeStop(stop.id, { name });
    return ok(say("{name} kept.", { name }));
  },

  "stop-up": async (tools, fields) => {
    const { stop, stops, i } = await theirs(tools, fields.id);
    const above = stops[i - 1];
    if (above) await tools.store.swapStops(above.id, stop.id);
    return { redirect: PAGE };
  },

  /** What shows of a stop. The window sends every kind and way it lists, so one it didn't list stays as it was. */
  "stop-show": async (tools, fields) => {
    const { stop } = await theirs(tools, fields.id);
    const [kinds, ways, to] = [lines(fields.kinds), lines(fields.ways), lines(fields.to)];
    const off = KINDS.filter((k) =>
      kinds.includes(k) ? !fields[`kind-${k}`] : (stop.show?.off ?? []).includes(k),
    );
    if (kinds.length && kinds.every((k) => off.includes(k)))
      throw new ArgError(say("Leave at least one kind on."));
    if (ways.length && !to.length) throw new ArgError(say("Tick at least one place it goes to."));
    const first = KINDS.find((k) => k === fields.first);
    const show: Shown = {
      ...(off.length ? { off } : {}),
      ...(first ? { first } : {}),
      // All of them ticked is no choice: a new one shows too.
      ...(to.length < ways.length ? { to: ways.filter((w) => to.includes(w)) } : {}),
    };
    await tools.store.changeStop(stop.id, { show });
    return ok(say("{name} kept.", { name: shortName(stop.name) }));
  },

  "route-save": async (tools, fields) => {
    const { store, planner } = tools;
    const { was, leaves } = fields;
    const name = field(fields, "name", say("Name"));
    const time = leaves && /^([01]\d|2[0-3]):[0-5]\d$/.test(leaves) ? { leaves } : {};
    // Home to work may be in two countries: the one the page shows.
    const old = was ? (await readKept(store, tools.now)).routes.find((r) => r.name === was) : undefined;
    if (was && !old) throw new ArgError(say("That route is gone."));
    const end = async (which: "from" | "to") => {
      const text = field(fields, which, which === "from" ? say("From") : say("To"));
      const id = fields[`${which}Id`]?.trim();
      if (id) return { name: text, place: stopIn({ id, name: text }).id };
      return resolvePlace(planner, text, (await store.country()) ?? undefined, await store.stops());
    };
    const country = old?.country ?? (await store.country()) ?? undefined;
    const route = {
      name,
      from: await end("from"),
      to: await end("to"),
      ...(country ? { country } : {}),
      ...time,
    };
    if (!was) {
      if ((await store.saveRoute(route)) === "full")
        throw new ArgError(say("That's {n} routes already. Remove one to add another.", { n: MOST_ROUTES }));
    } else if (!(await store.changeRoute(was, route)))
      throw new ArgError(say("You have a route {name} already.", { name }));
    return ok(say("{name} kept.", { name }));
  },

  "route-remove": async (tools, { name = "" }) => {
    const gone = await tools.store.removeRoute(name, await tools.store.country());
    if (!gone) throw new ArgError(say("That route is gone."));
    return ok(say("Route removed."), PAGE, await lastGone(tools));
  },
};
