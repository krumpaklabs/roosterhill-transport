/**
 * Every call a Connector makes to the outside world goes through `outside`: it reaches only the hosts the caller
 * names, gives up after a set time and stops reading an answer that is larger than a Connector could want. So an
 * Agent can't have a Connector carry the Person's data to an address of its own, and one slow or hostile source can't
 * hold a Person's request, a sync or a scheduled run open.
 */

export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

type OutsideLimits = {
  /** How long the source gets to answer, headers and body together. */
  ms?: number;
  /** The largest answer read, in bytes. */
  bytes?: number;
};

/**
 * Where a call may go: these host names, or those a check allows. `ANY_SITE` is only for an address the Person
 * themselves saw and chose, never for one an Agent sent.
 */
type Hosts = readonly string[] | ((url: URL) => boolean);

/** Any public site but RoosterHill itself. */
export const ANY_SITE: Hosts = ({ hostname }) =>
  hostname !== "roosterhill.app" && !hostname.endsWith(".roosterhill.app");

/** How many times a source may send a call on to another address, each checked like the first. */
const HOPS = 3;
const MOVED = [301, 302, 303, 307, 308];

const OUTSIDE_MS = 10_000;
const OUTSIDE_BYTES = 8 * 1024 * 1024;

/**
 * Thrown when a source was too slow, sent too much, or is none this call may reach. The message names the host, never
 * the full address.
 */
export class OutsideError extends Error {
  constructor(
    message: string,
    readonly why: "slow" | "large" | "host",
  ) {
    super(message);
    this.name = "OutsideError";
  }
}

const plainOnly = (headers: Headers) =>
  new Headers([...headers].filter(([name]) => name === "accept" || name === "user-agent"));

const addressOf = (input: RequestInfo | URL) => (input instanceof Request ? input.url : String(input));

/** Where a source sends the call on to. Many still write http there: it is asked over https, like everything else. */
function sentTo(location: string, from: URL): string {
  const to = URL.parse(location, from);
  if (to?.protocol === "http:" && to.port === "") to.protocol = "https:";
  return to?.href ?? "";
}

/** The address, when it is a plain https one this call may reach. Throws otherwise, naming the host only. */
function allowed(address: string, hosts: Hosts): URL {
  const url = URL.canParse(address) ? new URL(address) : undefined;
  const plain = url?.protocol === "https:" && !url.username && !url.password && url.port === "";
  if (url && plain && (typeof hosts === "function" ? hosts(url) : hosts.includes(url.hostname))) return url;
  throw new OutsideError(`${url?.hostname || "That address"} is not a site this Connector reads.`, "host");
}

/**
 * `fetcher` for these hosts only, with a time limit and a size limit. A read that a source sends on is followed, each
 * address checked like the first, and its key stays with the host it was for. A signal the caller gave still stops
 * the call too.
 */
export function outside(
  hosts: Hosts,
  fetcher: Fetch = (input, init) => fetch(input, init),
  limits: OutsideLimits = {},
): Fetch {
  const ms = limits.ms ?? OUTSIDE_MS;
  const bytes = limits.bytes ?? OUTSIDE_BYTES;
  return async (input, init) => {
    let url = allowed(addressOf(input), hosts);
    const host = url.hostname;
    const slow = () =>
      new OutsideError(`${host} took longer than ${Math.round(ms / 1000)} s to answer.`, "slow");
    const large = () => new OutsideError(`${host} sent more than a Connector reads.`, "large");
    const timer = AbortSignal.timeout(ms);
    const given = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const signal = given ? AbortSignal.any([timer, given]) : timer;
    let response: Response;
    try {
      response = await fetcher(input, { ...init, signal, redirect: "manual" });
      const asked = input instanceof Request ? input : init;
      let headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      for (let hop = 0; MOVED.includes(response.status); hop++) {
        await response.body?.cancel().catch(() => undefined);
        const next = allowed(sentTo(response.headers.get("Location") ?? "", url), hosts);
        if (hop === HOPS || (asked?.method ?? "GET") !== "GET")
          throw new OutsideError(`${host} sent the call on to another address.`, "host");
        // A key, in whatever header, goes only to the host it was for.
        if (next.hostname !== url.hostname) headers = plainOnly(headers);
        url = next;
        response = await fetcher(url.href, { headers, signal, redirect: "manual" });
      }
    } catch (error) {
      if (timer.aborted) throw slow();
      throw error;
    }
    if (Number(response.headers.get("content-length")) > bytes) {
      await response.body?.cancel().catch(() => undefined);
      throw large();
    }
    if (!response.body) return response;
    let read = 0;
    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          read += chunk.byteLength;
          if (read > bytes) controller.error(large());
          else if (timer.aborted) controller.error(slow());
          else controller.enqueue(chunk);
        },
      }),
    );
    const answer = new Response(counted, response);
    // Where it came from in the end, as fetch itself says it.
    Object.defineProperty(answer, "url", { value: url.href });
    return answer;
  };
}
