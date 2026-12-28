// The new Transport pages beside their drawings: `pnpm drawn transport`. Each is made by the code that makes the real one,
// from a made-up morning.
import type { DrawnCard, DrawnPage, ToolResult } from "@roosterhill/connector";
import type { Drawn } from "@roosterhill/connector/drawn";
import { leavingSoon, planJourney } from "../src/journeys/journey-tools";
import { departuresCard, savedStopCard } from "../src/look/cards";
import { MAY } from "../src/may";
import type { SavedStop } from "../src/store";
import { at, commuter, HOME, madeUpPlanner, NOW, type Scene, STOPS } from "./made-up";
import { storeInMemory } from "./memory";
import { AT_HOME, following, page, person, tap } from "./people";

const UTRECHT = "Utrecht Centraal";

const main = await person();
const id = (name: string) => STOPS[name]?.id ?? "";
const zuid = id("Station Zuid");
await tap(main, "place", { end: "from", place: HOME.place, name: HOME.name, at: HOME.place });
await tap(main, "place", { end: "to", place: "nl-OpenOV_stoparea:utrecht", name: UTRECHT, at: "" });
const draft = JSON.parse((await main.store.memo("draft")) ?? "{}");
await main.store.setMemo("draft", JSON.stringify({ ...draft, day: "2026-12-25", time: "08:00" }));
const transport = await page(main);
const opened = await page(await person());
const tapped = await person();
await tap(tapped, "run", {
  trip: "spr-08:12",
  stop: id("Duivendrecht"),
  name: "Duivendrecht",
  time: at("08:12"),
  line: "Sprinter",
  headsign: UTRECHT,
});
const vehicle = await page(tapped);
// The same journey, before where it goes is kept; the last way of all is cancelled.
const planning = await person({ changes: { "ic-08:53": { cancelled: true } } });
await tap(planning, "go", { destination: "Work", ...AT_HOME });
await planning.store.removeDestination("Work", "NL");
const ways = await page(planning, "ways");
const journey = await page(planning, "way-0");

const searching = await person();
await tap(searching, "stop-find", { q: "dam" });
const adding = await page(searching);

const looking = await person();
await tap(looking, "station", { id: zuid, name: "Station Zuid", at: "52.3389,4.873" });
const board = await page(looking);

const [leaving, waiting, riding] = [
  await following({ step: 0, full: true }),
  await following({ step: 1, full: true, now: new Date(at("08:09")) }),
  await following({ step: 2, full: true, now: new Date(at("08:20")) }),
];
const tomorrow = await following({ step: 1, full: true, now: new Date("2026-12-23T09:50:00Z") });
const small = await following({ step: 0 });

/** Following when something changes (the boards FollowSteps and FollowTrouble), and the page's own states. */
const [station, train] = [new Date(at("08:09")), new Date(at("08:31"))];
const late = await following({
  step: 1,
  full: true,
  now: station,
  scene: { changes: { "spr-08:12": { late: 6 } } },
});
const moved = await following({
  step: 1,
  full: true,
  now: new Date(at("08:06")),
  scene: { changes: { "spr-08:12": { track: "5" } } },
});
const gone = await following({
  step: 1,
  full: true,
  now: new Date(at("08:01")),
  scene: { changes: { "spr-08:12": { cancelled: true } } },
});
const tight = await following({
  step: 2,
  to: "Airport",
  full: true,
  now: new Date(at("08:39")),
  scene: { changes: { "spr-schiphol": { late: 3 } } },
});
const change = await following({ step: 2, to: "Airport", full: true, now: new Date(at("08:36")) });
const there = await following({ step: 3, full: true, now: train });

const nobody = { ...(await person()), store: storeInMemory() };
const checking = await person({
  changes: { "spr-08:12": { cancelled: true, notice: { headerText: "No Sprinters until 09:00" } } },
});
await tap(checking, "disruptions", AT_HOME);
const checked = await page(checking);
const night = await page(await person({ night: "05:42" }));
const timetable = await page(await person({ timetable: true }));
const down = await page(await person({ down: true }));
const full = await person();
for (const name of ["Dam", "Strandvliet"]) await full.store.saveStop(STOPS[name] as SavedStop);
const four = await page(full);
const nowhere = await person({ noWay: true });
await tap(nowhere, "go", { destination: "Work", ...AT_HOME });
const none = await page(nowhere, "ways");

/** What the assistant's question gives: the card of the answer. */
async function chat(
  asks: typeof planJourney,
  args: Record<string, unknown> = {},
  scene: Scene = {},
  empty = false,
) {
  const store = empty ? storeInMemory() : await commuter(storeInMemory());
  if (asks === planJourney) await store.removeDestination("Work", "NL");
  const answer: ToolResult = await asks(
    {
      store,
      planner: madeUpPlanner(scene),
      now: NOW,
      streets: (input, init) => fetch(input, init),
    },
    args,
  );
  if (!answer.card) throw new Error(answer.text);
  return answer.card;
}
const toWork = { from: "Home", to: UTRECHT };
async function leaves(name: string, make: typeof departuresCard) {
  const { tz, departures } = await madeUpPlanner().departures(id(name));
  return make({ id: id(name), name, tz, departures }, name, name === "Duivendrecht", NOW);
}

const of =
  (shows: DrawnPage, drawing: string, drawnTab?: string) =>
  (name: string, window?: string, drawnWindow?: string): Drawn => ({
    name,
    shows,
    may: MAY,
    drawing,
    ...(drawnTab ? { drawnTab } : {}),
    ...(window ? { window } : {}),
    ...(drawnWindow ? { drawnWindow } : {}),
  });
const card = (name: string, drawing: string, shows: DrawnCard): Drawn => ({
  name: `Chat, ${name}`,
  drawing,
  card: shows,
});
const [one, way, all] = [of(transport, "Transport"), of(journey, "Journey"), of(ways, "Transport", "ways")];

export const drawn: Drawn[] = [
  of(opened, "Transport")("Transport"),
  one("Transport, From and To picked"),
  one("Transport, more", "more", "more"),
  one("Country", "country", "country"),
  one("From", "from", "from_"),
  one("To", "to", "to_"),
  one("When", "when", "when"),
  one("How you travel", "how", "how"),
  of(vehicle, "Transport")("One departure", "run", "dep"),
  one("All departures", "all-0", "alld"),
  one("A stop, more", "stop-0", "stopm"),
  one("A stop, what to show", "show-0", "stopset"),
  of(adding, "Transport")("Add a stop", "add-stop", "addstop"),
  one("A destination", "destination-1", "route"),
  one("Your destinations", "destinations", "routesw"),
  one("Add a destination", "destination-new"),
  of(checked, "Transport")("Disruptions", "disruptions", "g_tr"),
  of(checked, "Transport")("What is going on", "notice-0", "dis"),
  one("Close to you", "near", "g_near"),
  one("What to be told", "tell", "tellj"),
  of(board, "Transport")("A station tapped", "station"),
  all("All ways"),
  way("Journey"),
  way("Journey, more", "more", "jmore"),
  way("Journey, send to someone", "send", "sendj"),
  way("Journey, all stops", "stops", "allst"),
  of(leaving, "Follow")("Follow, leave home"),
  of(waiting, "Follow", "st")("Follow, at the station"),
  of(riding, "Follow", "tr")("Follow, on the train"),
  of(small, "Follow", "small")("Follow, small"),
  of(small, "Follow")("Follow, stop", "stopping", "stopf"),
  of(tomorrow, "Follow", "st")("State: followed for tomorrow"),
  of(late, "Follow", "st")("State: late, a quicker one"),
  of(moved, "Follow", "st")("State: another track"),
  of(gone, "Follow", "st")("State: cancelled"),
  of(tight, "Follow", "st")("State: may miss the next one"),
  of(change, "Follow", "st")("State: a change"),
  of(there, "Follow", "tr")("State: you are there"),
  of(await page(nobody), "Transport")("State: nothing saved yet"),
  of(night, "Transport")("State: after midnight"),
  of(timetable, "Transport")("State: no live times"),
  of(down, "Transport")("State: the planner is down"),
  of(four, "Transport")("State: four stops is the most", "add-stop", "addstop"),
  of(none, "Transport", "ways")("State: no way found"),
  card("a journey", "A journey", await chat(planJourney, toWork)),
  card("all ways", "All ways", await chat(planJourney, { ...toWork, all: true })),
  card(
    "later ones",
    "A tap writes plain words in the chat, never codes",
    await chat(planJourney, { ...toWork, all: true, time: at("08:30") }),
  ),
  card("departures", "Departures", await leaves("Duivendrecht", departuresCard)),
  card("trams", "Trams, by where they go next", await leaves("Dam", departuresCard)),
  card(
    "a stop saved",
    "A stop saved",
    await leaves("Strandvliet", (stop, _asked, _saved, now) => savedStopCard(stop, now)),
  ),
  card(
    "a route in trouble",
    "Your route has trouble",
    await chat(
      leavingSoon,
      {},
      { changes: { "spr-08:12": { cancelled: true, notice: { headerText: "No Sprinters until 09:00" } } } },
    ),
  ),
  card("nothing kept", "Transport", await chat(leavingSoon, {}, {}, true)),
];
