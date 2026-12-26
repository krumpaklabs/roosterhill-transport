import { WorkerEntrypoint } from "cloudflare:workers";
import type {
  Caller,
  ConnectorWithActions,
  ConnectorWithData,
  ConnectorWithGlance,
  ConnectorWithHome,
  ConnectorWithMap,
  ConnectorWithSuggest,
  ConnectorWithUndo,
  HomeAsk,
  MapSpot,
  News,
  Quiet,
} from "@roosterhill/connector";
import { cachedFetch } from "@roosterhill/connector/cached";
import { renamed } from "@roosterhill/connector/old-names";
import { outside } from "@roosterhill/connector/outside";
import { skillFiles } from "@roosterhill/connector/skill";
import { spoken } from "@roosterhill/connector/spoken";
import type { Language } from "@roosterhill/connector/words";
import { newPlanner, streets } from "./journeys/planner";
import { suggestStops } from "./load";
import { act } from "./look/actions";
import { glanceOf } from "./look/glance";
import { transportHome } from "./look/home";
import { stationsIn } from "./look/map/on-map";
import { transportPage } from "./look/page";
import { suggestNear, suggestPlaces } from "./look/plan/suggest";
import { MAY } from "./may";
import { OLD_NAMES } from "./old-names";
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
    ConnectorWithActions,
    ConnectorWithData,
    ConnectorWithGlance,
    ConnectorWithHome,
    ConnectorWithMap,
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

  /** Getters give each title in the language asked for; a plain copy goes over to the Hub. */
  tools(_language?: Language) {
    return structuredClone(TOOLS);
  }

  may(_language?: Language) {
    return structuredClone(MAY);
  }

  async speaks({ email, language = "en" }: Caller) {
    await transportStoreFor(this.env, email).speak(language);
  }

  skills() {
    return skillFiles(SKILL);
  }

  /** What a tool was called before, until 10 January 2027. */
  renamed(tool: string, args: Record<string, unknown>) {
    return renamed(OLD_NAMES, tool, args);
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

  /** The Person's Transport page on the Dashboard; all ways and one journey have pages of their own. */
  page(caller: Caller, sub?: string) {
    return transportPage(this.workingFor(caller), sub);
  }

  /** What Transport says in All, and what can be done in it from any page. */
  glance(caller: Caller) {
    return glanceOf(transportStoreFor(this.env, caller.email));
  }

  /** The next journey, for Home. */
  home(caller: Caller, ask: HomeAsk) {
    return transportHome(transportStoreFor(this.env, caller.email), ask);
  }

  /** A button on a Transport page, for the Person the Hub named. */
  act(caller: Caller, action: string, fields: Record<string, string>) {
    return act(this.workingFor(caller), action, fields);
  }

  /** What the Person can pick as they type: stops, places to plan from or to, and the stops around a spot. */
  async suggest(caller: Caller, list: string, q: string) {
    const store = transportStoreFor(this.env, caller.email);
    if (list === "stops") return suggestStops(store, newPlanner(), q);
    if (list === "places") return suggestPlaces(store, newPlanner(), q);
    // For a field, which takes the place itself: none of them opens anything.
    if (list === "addresses")
      return (await suggestPlaces(store, newPlanner(), q)).map(({ href: _, ...place }) => place);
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

  /** The bell has none of these: a journey's news is old by the time anyone looks. */
  news(): News[] {
    return [];
  }

  async quiet(caller: Caller, hours: Quiet | null) {
    await transportStoreFor(this.env, caller.email).setQuiet(hours);
  }

  /** What the Person deleted in the last 7 days, for Settings. */
  recentlyDeleted(caller: Caller) {
    return transportStoreFor(this.env, caller.email).recentlyDeleted();
  }

  bringBack(caller: Caller, id: string) {
    return transportStoreFor(this.env, caller.email).bringBack(id);
  }

  /** Delete everything, on Settings. */
  async empty(caller: Caller) {
    await transportStoreFor(this.env, caller.email).empty();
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

spoken(TransportConnector);
