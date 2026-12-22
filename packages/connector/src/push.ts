import { SignJWT } from "jose";
import { type Fetch, outside } from "./outside";

/**
 * Web Push without a payload (Fitness's rest alerts, Flights' price alerts, Transport's journey), so nothing needs
 * encrypting: the phone's service worker shows the alert by itself, or asks the Hub what to say (kit/push). Each
 * request is signed with the Person's own VAPID key (ES256 with jose and WebCrypto), kept in their store.
 */

/** A phone's push subscription, as its browser gave it. */
export type PushSubscription = { endpoint: string; p256dh: string; auth: string };

/** The browsers' own push services. The store only ever calls these, never an address a page sent. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^(?:[a-z0-9-]+\.)*push\.apple\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^[a-z0-9-]+\.notify\.windows\.com$/,
];

/** True for an https address at one of the browsers' push services, with no user name or password in it. */
export function pushHost(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.port === "" &&
      PUSH_HOSTS.some((host) => host.test(url.hostname))
    );
  } catch {
    return false;
  }
}

/** Calls to the browsers' push services, and nowhere else. */
export const toPhones: Fetch = outside((url) => pushHost(url.href));

/** The subscription's keys, as the browser gives them: base64url, of the sizes P-256 and Web Push use. */
export const PUSH_KEY = /^[A-Za-z0-9_-]{80,100}$/;
export const PUSH_AUTH = /^[A-Za-z0-9_-]{16,32}$/;

/**
 * An empty push to one phone, signed for its push service. It lives `ttl` seconds at most while the phone is away: a
 * minute for a rest that ends (and high urgency), longer for a price that dropped.
 */
export async function pushRequest(
  endpoint: string,
  key: CryptoKey,
  publicKey: string,
  now = Date.now(),
  { ttl = 60, urgency = "high" }: { ttl?: number; urgency?: "high" | "normal" } = {},
) {
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "ES256", typ: "JWT" })
    .setAudience(new URL(endpoint).origin)
    .setSubject("https://roosterhill.app")
    .setExpirationTime(Math.floor(now / 1000) + 12 * 3600)
    .sign(key);
  return new Request(endpoint, {
    method: "POST",
    headers: {
      Authorization: `vapid t=${token}, k=${publicKey}`,
      TTL: String(ttl),
      Urgency: urgency,
      "Content-Length": "0",
    },
  });
}

/** Bytes as base64url, without padding. */
export function base64url(bytes: ArrayBuffer) {
  let s = "";
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** A new VAPID key pair (P-256): the private half as a JWK to keep in the Person's store, the public half for pages. */
async function newPushKey(): Promise<{ privateJwk: string; publicKey: string }> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey;
  return {
    privateJwk: JSON.stringify(jwk),
    publicKey: base64url((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
  };
}

/** The kept private half, ready to sign with (and only to sign). */
function importPushKey(privateJwk: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "jwk",
    JSON.parse(privateJwk) as JsonWebKey,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
}

/** A subscription the Hub posted, checked: only a browser's own push service, and keys of the right shape. */
export function readPushSubscription(fields: Record<string, string>): PushSubscription | null {
  const sub = {
    endpoint: (fields.endpoint ?? "").trim(),
    p256dh: fields.p256dh ?? "",
    auth: fields.auth ?? "",
  };
  return sub.endpoint.length <= 1024 &&
    pushHost(sub.endpoint) &&
    PUSH_KEY.test(sub.p256dh) &&
    PUSH_AUTH.test(sub.auth)
    ? sub
    : null;
}

/** The part of a store's SQL that the key needs. */
type Sql = { exec(query: string, ...values: unknown[]): { toArray(): Record<string, unknown>[] } };

/** A Person's own signing key, from their store's `push_key` table; made and saved the first time. */
async function savedPushKey(sql: Sql): Promise<{ key: CryptoKey; publicKey: string }> {
  const row = sql.exec("SELECT private_jwk, public FROM push_key").toArray()[0];
  if (row) return { key: await importPushKey(String(row.private_jwk)), publicKey: String(row.public) };
  const made = await newPushKey();
  sql.exec(
    "INSERT INTO push_key (id, private_jwk, public) VALUES (1, ?, ?) ON CONFLICT (id) DO NOTHING",
    made.privateJwk,
    made.publicKey,
  );
  return savedPushKey(sql);
}

/** The tables of `Phones`, made with a store's own. */
export function pushTables(sql: Sql) {
  sql.exec(
    "CREATE TABLE IF NOT EXISTS push_key (id INTEGER PRIMARY KEY CHECK (id = 1), private_jwk TEXT NOT NULL, public TEXT NOT NULL)",
  );
  sql.exec(
    "CREATE TABLE IF NOT EXISTS push_sub (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL)",
  );
}

/** The phones and browsers a Person gets notifications on, in their store, and the key their pushes are signed with. */
export class Phones {
  constructor(private readonly sql: Sql) {}

  /** The Person's own VAPID public key (P-256, base64url), made the first time it is asked for. */
  async publicKey(): Promise<string> {
    return (await savedPushKey(this.sql)).publicKey;
  }

  /** Keeps a subscription. The caller has checked it (readPushSubscription). */
  add(sub: PushSubscription) {
    this.sql.exec(
      `INSERT INTO push_sub (endpoint, p256dh, auth) VALUES (?, ?, ?)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth`,
      sub.endpoint,
      sub.p256dh,
      sub.auth,
    );
  }

  all(): PushSubscription[] {
    return this.sql
      .exec("SELECT endpoint, p256dh, auth FROM push_sub ORDER BY endpoint")
      .toArray() as PushSubscription[];
  }

  /** One whose subscription is gone (its push service said 404 or 410). */
  drop(endpoint: string) {
    this.sql.exec("DELETE FROM push_sub WHERE endpoint = ?", endpoint);
  }

  forget() {
    this.sql.exec("DELETE FROM push_sub");
  }

  /** One signed, empty push for each of them. */
  async pushes(now = Date.now(), options: Parameters<typeof pushRequest>[4] = {}): Promise<Request[]> {
    return (await this.signed(now, options)).map((p) => p.push);
  }

  /** Wakes each of them now, and says how many pushes were taken; one that is gone is dropped. */
  async wake(options: Parameters<typeof pushRequest>[4] = {}, send: Fetch = toPhones): Promise<number> {
    const taken = await Promise.all(
      (await this.signed(Date.now(), options)).map(async ({ endpoint, push }) => {
        const answer = await send(push).catch(() => null);
        if (answer?.status === 404 || answer?.status === 410) this.drop(endpoint);
        return answer?.ok ?? false;
      }),
    );
    return taken.filter(Boolean).length;
  }

  private async signed(now: number, options: Parameters<typeof pushRequest>[4]) {
    const subs = this.all().filter((s) => pushHost(s.endpoint));
    if (subs.length === 0) return [];
    const { key, publicKey } = await savedPushKey(this.sql);
    return Promise.all(
      subs.map(async ({ endpoint }) => ({
        endpoint,
        push: await pushRequest(endpoint, key, publicKey, now, options),
      })),
    );
  }
}
