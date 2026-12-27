import { env, exports } from "cloudflare:workers";
import { answersOf } from "@roosterhill/connector/answers";
import { lastingFetch } from "@roosterhill/connector/lasting";
import { pageSays } from "@roosterhill/connector/says";
import { downFaults } from "@roosterhill/connector/testing/down";
import { afterEach, describe, expect, it, vi } from "vitest";
import { transportPage } from "../../src/look/page";
import { holdsFor, isShared } from "../../src/services/cache";
import { Transitous } from "../../src/services/transitous";
import { transportStoreFor } from "../../src/store";
import { call } from "../../src/tools";
import { fakeTransitous, STOPTIMES } from "../fake";

const STOP = { id: "nl:overtoom", name: "Overtoom", lat: 52.36, lon: 4.87, country: "NL" };
let n = 0;
async function someone() {
  const me = { email: `down${++n}@example.com` };
  const store = transportStoreFor(env, me.email);
  await store.setCountry("NL");
  await store.saveStop({ ...STOP, id: `${STOP.id}${n}` });
  return { me, store };
}

/** Transitous with its answers kept, which can go down. */
function lasting() {
  const fake = fakeTransitous({ "/api/v6/stoptimes": STOPTIMES });
  const is = { down: false };
  const fetcher = lastingFetch({
    answers: answersOf(env),
    fetcher: async (r) => (is.down ? new Response("", { status: 503 }) : fake.fetcher(r as Request)),
    holds: holdsFor,
  });
  return { planner: new Transitous(fetcher), asked: fake.asked, is };
}

const at = (clock: string) => vi.setSystemTime(new Date(`2026-12-21T${clock}Z`));
afterEach(() => {
  vi.useRealTimers();
});

describe("while Transitous is down", () => {
  it("shows the last times it gave, says when that was, and calls none of them live", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    at("07:10:00");
    const { me, store } = await someone();
    const { planner, is } = lasting();
    const page = async () => pageSays((await transportPage({ store, planner, now: new Date() })) as never);
    expect(await page()).toContain("3 min late");
    is.down = true;
    at("07:12:00");
    const said = await page();
    expect(said).toContain("No new times now. These are from 08:10.");
    expect(said).toContain("Timetable");
    expect(said).not.toContain("min late");
    const told = await call(env, me, "leaving_soon", {}, planner);
    expect(JSON.parse(told.text).stops[0]).toMatchObject({ savedAt: "2026-12-21T07:10:00.000Z" });
    // All of them have left: old times are no times.
    at("07:40:00");
    expect(await page()).toContain("The journey planner doesn't answer");
  });

  it("keeps its pages, its tile and its lines on Home", async () => {
    const { me } = await someone();
    expect(await downFaults(exports.default, me)).toEqual([]);
  }, 40_000);
});

it("asks one question for each stop when the page opens", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  at("07:10:00");
  const { store } = await someone();
  const { planner, asked } = lasting();
  await transportPage({ store, planner, now: new Date() });
  expect(asked.map((r) => new URL(r.url).pathname)).toEqual(["/api/v6/stoptimes"]);
});

it("shares nothing that was typed, nor where somebody is or goes", () => {
  const shared = (path: string) => isShared(new URL(path, "https://x"));
  expect(["/api/v6/stoptimes?stopId=a", "/api/v6/trip?tripId=a"].every(shared)).toBe(true);
  expect(
    [
      "/api/v1/geocode?text=home",
      "/api/v6/plan?fromPlace=52.1,4.9",
      "/api/v6/stoptimes?center=52.1,4.9",
    ].some(shared),
  ).toBe(false);
});
