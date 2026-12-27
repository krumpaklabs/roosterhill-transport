import { runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { type AnswerKeeper, answersOf, keptIn } from "@roosterhill/connector/answers";
import { type Holds, lastingFetch, savedAt } from "@roosterhill/connector/lasting";
import { describe, expect, it } from "vitest";

const answers = answersOf(env);
let n = 0;
/** A source that says what `now` holds: a text, a status, or never anything. */
function source(holds: Holds = { fresh: 60, old: 3600 }, keeper: AnswerKeeper = answers) {
  const url = `https://source.example/${++n}`;
  const now: { says: string | number | "hangs" } = { says: "first" };
  let asked = 0;
  const fetcher = async () => {
    asked++;
    if (now.says === "hangs") return new Promise<Response>(() => undefined);
    return typeof now.says === "number"
      ? new Response("no", { status: now.says })
      : new Response(now.says, { headers: { "Content-Type": "text/x-test" } });
  };
  const ask = lastingFetch({ answers: keeper, fetcher, holds: () => holds });
  return { now, asked: () => asked, ask: () => ask(url), url };
}

/** Answers that were given an hour ago. */
const hourAgo = (): AnswerKeeper => {
  const stub = env.ANSWERS.get(env.ANSWERS.idFromName("answers"));
  return {
    get: (key) => answers.get(key),
    put: (key, said, holds) =>
      runInDurableObject(stub, (_, ctx) => {
        keptIn(ctx.storage.sql, () => Date.now() - 3_600_000).put(key, said, holds);
      }),
  };
};
const OLD: Holds = { fresh: 60, old: 86_400 };

describe("an outside source that may be down for a while", () => {
  it("isn't asked again while its answer is fresh", async () => {
    const s = source();
    await s.ask();
    const again = await s.ask();
    expect([await again.text(), again.headers.get("Content-Type")]).toEqual(["first", "text/x-test"]);
    expect(savedAt(again)).toBeUndefined();
    expect(s.asked()).toBe(1);
  });

  it("is asked once for two of the same question at the same moment", async () => {
    const s = source();
    const [a, b] = await Promise.all([s.ask(), s.ask()]);
    expect([await a.text(), await b.text(), s.asked()]).toEqual(["first", "first", 1]);
  });

  it.each([503, 429, 403])(
    "shows its last answer with its time when it says %i, and rests a minute",
    async (status) => {
      const s = source(OLD, hourAgo());
      await s.ask();
      s.now.says = status;
      const old = await s.ask();
      expect([old.status, await old.text()]).toEqual([200, "first"]);
      expect(Date.now() - Date.parse(savedAt(old) ?? "")).toBeGreaterThan(3_500_000);
      await s.ask();
      expect(s.asked()).toBe(2);
    },
  );

  it("shows its last answer when it hangs, after three seconds", async () => {
    const s = source(OLD, hourAgo());
    await s.ask();
    s.now.says = "hangs";
    const began = Date.now();
    expect(await (await s.ask()).text()).toBe("first");
    expect(Date.now() - began).toBeLessThan(5_000);
  });

  it("asks again and shows the new answer when it is back", async () => {
    const s = source(OLD, hourAgo());
    await s.ask();
    s.now.says = "second";
    const now = await s.ask();
    expect([await now.text(), savedAt(now)]).toEqual(["second", undefined]);
  });

  it("shows what changes slowly at once, and asks behind the page", async () => {
    const s = source({ ...OLD, quiet: 7200 }, hourAgo());
    await s.ask();
    s.now.says = "hangs";
    const now = await s.ask();
    expect([await now.text(), savedAt(now), s.asked()]).toEqual(["first", undefined, 2]);
  });

  it("never shows an answer past its time, nor one that may not be shown old", async () => {
    for (const holds of [{ fresh: 60 }, { fresh: 60, old: 600 }]) {
      const s = source(holds, hourAgo());
      await s.ask();
      s.now.says = 503;
      expect((await s.ask()).status).toBe(503);
    }
  });

  it("passes on that something isn't there, and never keeps that", async () => {
    const s = source();
    s.now.says = 404;
    expect((await s.ask()).status).toBe(404);
    s.now.says = "there now";
    expect(await (await s.ask()).text()).toBe("there now");
  });

  it("answers also when the store of answers is down", async () => {
    const down = async () => {
      throw new Error("restarting");
    };
    const s = source(OLD, { get: down, put: down });
    expect(await (await s.ask()).text()).toBe("first");
  });
});
