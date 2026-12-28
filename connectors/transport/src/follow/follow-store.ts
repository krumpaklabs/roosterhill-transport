// What a Person's store remembers of the page, and the journey they follow: its step, its times and what its notifications
// say. Where the Person was goes by itself. The base of TransportStore, which holds the rest.
import type { Notice, Quiet } from "@roosterhill/connector";
import { Phones, type PushSubscription, pushTables } from "@roosterhill/connector/push";
import { PersonStore } from "@roosterhill/connector/store";
import type { End, Following, LastPlan, Notifying, Travel } from "../data";
import type { Journey } from "../journeys/legs";
import { newPlanner } from "../journeys/planner";
import { isHere } from "../words/written";
import { FORGOTTEN_MS, liveJourney, over } from "./follow";
import { type NextOnes, nextOnes } from "./next-one";
import { AHEAD_FIRST, type Due, KINDS, type Kind, lookAgain, notices, untold, wantsNext } from "./notices";
import { rideStep, sameRides, stepNow } from "./rides";

/** How long after a ride arrived it is still looked up. */
const JUST_OVER_MS = 5 * 60_000;
/** How long a plan from or to where the Person was is kept at least. */
const HERE_MS = 12 * 3_600_000;

/** Whether a plan, or From and To as picked, has where the Person was in it: said so (`here`), by that name, or as one of these spots. */
function tellsWhere(kept: string | null, spots: string[]) {
  if (kept === null) return false;
  const { here, from, to, fromPlace, toPlace } = JSON.parse(kept) as {
    here?: true;
  } & Partial<Record<"from" | "to" | "fromPlace" | "toPlace", string | Partial<End>>>;
  if (here || (typeof from === "object" && from.here)) return true;
  return [from, to, fromPlace, toPlace].some((end) => {
    const { name, place } = typeof end === "object" ? end : { name: end, place: end };
    return (name !== undefined && isHere(name)) || (place !== undefined && spots.includes(place));
  });
}

/**
 * What the store remembers of the page (`memo`): what was last asked for, and what the Person set: how they travel
 * (`travel`), the notifications they don't want (`quiet`), how many minutes before a
 * ride leaves they are told (`ahead`), the places planned from and to lately (`used`), which countries have live times (`live`), and whether the country follows them (`auto`).
 */
export type Memo =
  | "found"
  | "plan"
  | "follow"
  | "notice"
  | "draft"
  | "board"
  | "disruptions"
  | "run"
  | "travel"
  | "quiet"
  | "ahead"
  | "used"
  | "live"
  | "auto";

export abstract class FollowStore extends PersonStore<Env> {
  protected tables(sql: SqlStorage) {
    sql.exec("CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    pushTables(sql);
    // What Disruptions found for the routes there were. DELETE this line after 10 January 2027.
    sql.exec("DELETE FROM setting WHERE key = 'memo:checked'");
    this.forgetJourney();
    // One from before these went by themselves (26 December 2026) goes at the next look.
    const old = ["plan", "draft"].some((key) => tellsWhere(this.memo(key as Memo), []));
    if (old && this.hereUntil() === null) this.set("here", "0");
  }

  /**
   * What the page last showed, by name: the stops a search found, the journeys a plan found, the journey followed. Kept
   * until the next one replaces it, so the page shows it after it reloads.
   */
  memo(key: Memo): string | null {
    const row = this.ctx.storage.sql
      .exec("SELECT value FROM setting WHERE key = ?", `memo:${key}`)
      .toArray()[0];
    return row ? String(row.value) : null;
  }

  /** `value` is JSON, as `memo` gives it back. `spots`: places in it where the Person most likely is. */
  async setMemo(key: Memo, value: string, spots: string[] = []) {
    this.put(key, value);
    if (key !== "plan" && key !== "draft") return;
    if (spots.length) this.set("spots", JSON.stringify([...new Set([...this.spots(), ...spots])]));
    if (!tellsWhere(value, this.spots())) return;
    // Long enough to look at it again, and until that journey is over; then nobody needs to know where they were.
    const ends = key === "plan" ? (JSON.parse(value) as LastPlan).journeys.map((j) => Date.parse(j.end)) : [];
    const until = Math.max(
      this.hereUntil() ?? 0,
      Date.now() + HERE_MS,
      ...ends.map((end) => end + FORGOTTEN_MS),
    );
    this.set("here", String(until));
    const next = await this.ctx.storage.getAlarm();
    if (next === null || next > until) await this.ctx.storage.setAlarm(until);
  }

  /** Where the Person was, as an assistant planned from there. They are known until those plans go. */
  private spots(): string[] {
    const row = this.ctx.storage.sql.exec("SELECT value FROM setting WHERE key = 'spots'").toArray()[0];
    return row ? (JSON.parse(String(row.value)) as string[]) : [];
  }

  protected put(key: Memo, value: string) {
    this.set(`memo:${key}`, value);
  }

  protected set(key: string, value: string) {
    this.ctx.storage.sql.exec(
      "INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      key,
      value,
    );
  }

  /** Follows a journey, in the place of the one before. */
  async follow(following: Following) {
    this.put("follow", JSON.stringify(following));
    await this.lookSoon();
  }

  /**
   * The step reached in the journey followed. Another journey by now, a step it doesn't have, or an older step than
   * one from another device changes nothing. In one go, so two quick taps can't pass each other.
   */
  async followStep(key: string, step: number, at: number) {
    const f = this.following();
    if (f?.key !== key || at < f.at || !Number.isInteger(step) || step < 0 || step > f.last) return;
    this.put("follow", JSON.stringify({ ...f, step, at }));
    await this.lookSoon();
  }

  /** The times its vehicles had last, so a ride that is over keeps the ones it ran at, and the ways on after the next one. */
  followNow(key: string, ran: Journey, next: NextOnes[] = []) {
    const f = this.following();
    if (f?.key === key && sameRides(f.journey, ran)) this.put("follow", JSON.stringify({ ...f, ran, next }));
  }

  async stopFollowing(key: string) {
    if (this.following()?.key === key) this.drop("follow");
    await this.lookSoon();
  }

  /** The kinds of notification the Person doesn't want, on any of their phones. */
  muted(): Kind[] {
    const off = JSON.parse(this.memo("quiet") ?? "[]") as string[];
    return KINDS.filter((k) => off.includes(k));
  }

  /** Turns one kind on or off, also for the journey followed now. */
  async tell(kind: Kind, on: boolean) {
    const rest = this.muted().filter((k) => k !== kind);
    this.put("quiet", JSON.stringify(on ? rest : [...rest, kind]));
    await this.lookSoon();
  }

  /** How many minutes before a ride leaves the Person is told. */
  ahead(): number {
    return JSON.parse(this.memo("ahead") ?? String(AHEAD_FIRST)) as number;
  }

  /** Another time from now on, also for the journey followed now. */
  async tellAhead(minutes: number) {
    this.put("ahead", JSON.stringify(minutes));
    const f = this.following();
    if (f?.told) this.put("follow", JSON.stringify({ ...f, told: untold(f.told, minutes, new Date()) }));
    await this.lookSoon();
  }

  setQuiet(hours: Quiet | null) {
    this.phones.setQuiet(hours);
  }

  private get phones() {
    return new Phones(this.ctx.storage.sql);
  }

  /** Whether a followed journey notifies any of the Person's phones, and the key a browser subscribes with. */
  async notifications(): Promise<Notifying> {
    return { on: this.phones.all().length > 0, key: await this.phones.publicKey() };
  }

  /** Keeps a phone's subscription, which turns notifications on. The caller has checked it (readPushSubscription). */
  async addPushSubscription(sub: PushSubscription) {
    this.phones.add(sub);
    await this.lookSoon();
  }

  /** Turns notifications off on the phone with this subscription, or on all of them. */
  async stopNotifying(endpoint?: string) {
    if (endpoint) this.phones.drop(endpoint);
    else this.phones.forget();
    await this.lookSoon();
  }

  /** What the last notification said, for the phone that was just woken by it. */
  notice(): Notice | null {
    const said = this.memo("notice");
    return said === null ? null : (JSON.parse(said) as Notice);
  }

  /** When it looks at the journey again, if it does (ms). */
  async nextLook(): Promise<number | null> {
    return this.looks() ? this.ctx.storage.getAlarm() : null;
  }

  private looks() {
    return this.following() !== null && this.phones.all().length > 0;
  }

  /** Looks at the journey at once while one is followed and a phone wants to hear of it; else not again. */
  private async lookSoon() {
    await this.wakeAt(this.looks() ? Date.now() + 1000 : null);
  }

  /** The one alarm is for the next look at the journey, or to forget where the Person was, whichever comes first. */
  private async wakeAt(look: number | null) {
    const f = this.following();
    const here = this.hereUntil();
    const at = [
      ...(look === null ? [] : [look]),
      ...(here === null ? [] : [here]),
      ...(f ? [Math.max(Date.now() + FORGOTTEN_MS, Date.parse(f.journey.end) + FORGOTTEN_MS + 60_000)] : []),
    ];
    if (at.length) await this.ctx.storage.setAlarm(Math.min(...at));
    else await this.ctx.storage.deleteAlarm();
  }

  /** Until when a plan from or to where the Person was is kept (ms); null when there is none. */
  private hereUntil(): number | null {
    const row = this.ctx.storage.sql.exec("SELECT value FROM setting WHERE key = 'here'").toArray()[0];
    return row ? Number(row.value) : null;
  }

  /** Forgets a journey nobody ended. */
  private forgetJourney(now = new Date()) {
    const f = this.following();
    if (f && over(f, now)) this.drop("follow");
  }

  /** Forgets the plan from or to where the Person was once its time is over. */
  protected forgetWhere(now = new Date()) {
    const until = this.hereUntil();
    if (until === null || until > now.getTime()) return;
    for (const key of ["plan", "draft"] as const)
      if (tellsWhere(this.memo(key), this.spots())) this.drop(key);
    const used = JSON.parse(this.memo("used") ?? "[]") as End[];
    if (this.spots().length)
      this.put("used", JSON.stringify(used.filter((u) => !this.spots().includes(u.place))));
    this.ctx.storage.sql.exec("DELETE FROM setting WHERE key IN ('here', 'spots')");
  }

  private drop(key: Memo) {
    this.ctx.storage.sql.exec("DELETE FROM setting WHERE key = ?", `memo:${key}`);
  }

  /**
   * While a journey is followed: its times now, and a push to the Person's phones when there is something to say
   * (notices.ts), one thing at a time. The push is empty: the phone asks what it says (`notice`).
   */
  override async alarm() {
    const now = new Date();
    this.forgetJourney(now);
    this.forgetWhere(now);
    const f = this.following();
    if (!f || this.phones.all().length === 0) return this.wakeAt(null);
    const planner = newPlanner(this.env);
    const j = f.ran ?? f.journey;
    // A ride just over is still looked up: it may have been held up in its last minutes.
    const step = rideStep(f);
    const at = (when: Date) => ({ ...f, lead: false, step: stepNow(j, step, when) });
    const [ran, next] = await Promise.all([
      liveJourney(planner, at(new Date(now.getTime() - JUST_OVER_MS))),
      wantsNext(f, now) ? nextOnes(planner, at(now), now, this.travel()) : f.next,
    ]);
    // Stopped, moved on or drawn by a page meanwhile: what is kept now counts.
    const kept = this.following();
    if (kept?.key !== f.key || !sameRides(kept.journey, ran)) return;
    const mine = { ...kept, ran, next };
    this.put("follow", JSON.stringify(mine));
    const [due, more] = notices(mine, now, { quiet: this.muted(), ahead: this.ahead() });
    // The phone asks for this one before the next takes its place.
    await this.wakeAt(more ? now.getTime() + 20_000 : lookAgain(mine, now, this.ahead()));
    if (due) await this.say(due, f.key);
  }

  /** Wakes the phones for one thing, remembered as said once a push service took it; else it is tried again soon. */
  private async say(due: Due, key: string) {
    this.put("notice", JSON.stringify(due.notice));
    const taken = await this.phones.wake({ ttl: 300 });
    const f = this.following();
    if (f?.key !== key || this.phones.all().length === 0) return;
    if (taken === 0) await this.wakeAt(Date.now() + 60_000);
    else this.put("follow", JSON.stringify({ ...f, told: { ...f.told, ...due.told } }));
  }

  private travel() {
    const kept = this.memo("travel");
    return kept === null ? undefined : (JSON.parse(kept) as Travel);
  }

  private following() {
    const kept = this.memo("follow");
    return kept === null ? null : (JSON.parse(kept) as Following);
  }
}
