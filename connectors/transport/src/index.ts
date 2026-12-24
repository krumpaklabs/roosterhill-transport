import { WorkerEntrypoint } from "cloudflare:workers";
import type {
  Caller,
  ConnectorWithActions,
  ConnectorWithMap,
  ConnectorWithNotice,
  ConnectorWithSuggest,
  ConnectorWithUndo,
  MapSpot,
} from "@roosterhill/connector";
import { cachedFetch } from "@roosterhill/connector/cached";
import { outside } from "@roosterhill/connector/outside";
import { act } from "./actions";
import { freshFor } from "./cache";
import { loadPage, suggestStops } from "./load";
import { stationsIn } from "./map";
import { MAY } from "./may";
import { NsPrices } from "./ns";
import { transportPage } from "./page";
import { newPlanner } from "./planner";
import { SKILL } from "./skill";
import { transportStoreFor } from "./store";
import { call, TOOLS } from "./tools";

export { TransportStore } from "./store";

/** The Transport Connector the Hub calls over its service binding (packages/connector). */
export default class TransportConnector
  extends WorkerEntrypoint<Env>
  implements
    ConnectorWithActions,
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
    return call(this.env, caller, tool, args, newPlanner());
  }

  /** The Person's Transport page on the Dashboard: one page, nothing under it. */
  async page(caller: Caller, sub?: string) {
    if (sub !== undefined) return null;
    return transportPage(
      await loadPage(transportStoreFor(this.env, caller.email), newPlanner(), new Date(), this.prices()),
    );
  }

  /** A button on the Transport page, for the Person the Hub named. */
  act(caller: Caller, action: string, fields: Record<string, string>) {
    return act(
      transportStoreFor(this.env, caller.email),
      newPlanner(),
      action,
      fields,
      new Date(),
      this.prices(),
    );
  }

  /** Stops for the From and To fields as the Person types (the only list this Connector suggests from). */
  async suggest(caller: Caller, list: string, q: string) {
    if (list !== "stops") return [];
    return suggestStops(transportStoreFor(this.env, caller.email), newPlanner(), q);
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
