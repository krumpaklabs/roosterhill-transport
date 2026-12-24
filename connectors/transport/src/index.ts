import { WorkerEntrypoint } from "cloudflare:workers";
import type {
  Caller,
  ConnectorWithActions,
  ConnectorWithGlance,
  ConnectorWithMap,
  ConnectorWithNotice,
  ConnectorWithSuggest,
  ConnectorWithUndo,
  EitherPage,
  MapSpot,
} from "@roosterhill/connector";
import { cachedFetch } from "@roosterhill/connector/cached";
import { outside } from "@roosterhill/connector/outside";
import { newPlanner, streets } from "./journeys/planner";
import { loadPage, suggestStops } from "./load";
import { newAct } from "./look/actions";
import { glanceOf } from "./look/glance";
import { newPage } from "./look/page";
import { suggestNear, suggestPlaces } from "./look/plan/suggest";
import { MAY } from "./may";
import { act } from "./page/actions";
import { stationsIn } from "./page/map";
import { transportPage } from "./page/page";
import { freshFor } from "./services/cache";
import { NsPrices } from "./services/ns";
import { SKILL } from "./skill";
import { transportStoreFor } from "./store";
import { call, TOOLS } from "./tools";

export { TransportStore } from "./store";

/** The Transport Connector the Hub calls over its service binding (packages/connector). */
export default class TransportConnector
  extends WorkerEntrypoint<Env>
  implements
    ConnectorWithActions<EitherPage>,
    ConnectorWithGlance,
    ConnectorWithMap,
    ConnectorWithNotice,
    ConnectorWithSuggest,
    ConnectorWithUndo
{
  /** NS train prices, when the deploy gave this Worker an NS key; without one, journeys show no prices. */
  private prices() {
    return this.env.NS_API_KEY
      ? new NsPrices(
          this.env.NS_API_KEY,
          cachedFetch(caches.default, outside(["gateway.apiportal.ns.nl"]), freshFor),
        )
      : undefined;
  }

  tools() {
    return TOOLS;
  }

  may() {
    return MAY;
  }

  skills() {
    return { "transport/SKILL.md": SKILL };
  }

  call(caller: Caller, tool: string, args: Record<string, unknown>) {
    return call(this.env, caller, tool, args, newPlanner(), streets());
  }

  /** What a page and its buttons work with, for this Person now. */
  private workingFor(caller: Caller) {
    return {
      store: transportStoreFor(this.env, caller.email),
      planner: newPlanner(),
      now: new Date(),
      prices: this.prices(),
    };
  }

  /** The Person's Transport page on the Dashboard. In the new look all ways and one journey have pages of their own. */
  async page(caller: Caller, sub?: string): Promise<EitherPage | null> {
    const work = this.workingFor(caller);
    if (caller.look === "new") return newPage(work, sub);
    if (sub !== undefined) return null;
    return transportPage(await loadPage(work.store, work.planner, work.now, work.prices));
  }

  /** What Transport says in All, and what can be done in it from any page. */
  glance(caller: Caller) {
    return glanceOf(transportStoreFor(this.env, caller.email));
  }

  /** A button on a Transport page, for the Person the Hub named. The new pages' have names of their own. */
  async act(caller: Caller, action: string, fields: Record<string, string>) {
    const work = this.workingFor(caller);
    const done = await newAct(work, action, fields);
    return done ?? act(work.store, work.planner, action, fields, work.now, work.prices);
  }

  /** What the Person can pick as they type: stops, places to plan from or to, and the stops around a spot. */
  async suggest(caller: Caller, list: string, q: string) {
    const store = transportStoreFor(this.env, caller.email);
    if (list === "stops") return suggestStops(store, newPlanner(), q);
    if (list === "places") return suggestPlaces(store, newPlanner(), q);
    return list === "near" ? suggestNear(newPlanner(), q) : [];
  }

  /** The stations on the page's map: nothing about the Person is asked or answered. */
  stationsIn(_caller: Caller, min: MapSpot, max: MapSpot, zoom: number) {
    return stationsIn(newPlanner(), min, max, zoom);
  }

  /** What the last notification about the journey said, for the phone it just woke (the Hub's /c/transport/notice). */
  notice(caller: Caller) {
    return transportStoreFor(this.env, caller.email).notice();
  }

  /** What the Person deleted in the last 7 days, for Settings. */
  recentlyDeleted(caller: Caller) {
    return transportStoreFor(this.env, caller.email).recentlyDeleted();
  }

  bringBack(caller: Caller, id: string) {
    return transportStoreFor(this.env, caller.email).bringBack(id);
  }

  /** Deletes everything this Connector holds for the Person (Remove on the Admin page). */
  async forget(caller: Caller) {
    await transportStoreFor(this.env, caller.email).forget();
  }

  // No address of its own: anything over HTTP is refused.
  override fetch() {
    return new Response("Not found", { status: 404 });
  }
}
