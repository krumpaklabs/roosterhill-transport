/**
 * Every call a Connector makes to the outside world goes through `outside`: it gives up after a set time and
 * stops reading an answer that is larger than a Connector could want, so one slow or hostile source can't hold a
 * Person's request, a sync or a scheduled run open.
 */

export type Fetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export type OutsideLimits = {
  /** How long the source gets to answer, headers and body together. */
  ms?: number;
  /** The largest answer read, in bytes. */
  bytes?: number;
};

export const OUTSIDE_MS = 10_000;
export const OUTSIDE_BYTES = 8 * 1024 * 1024;

/** Thrown when a source was too slow or sent too much. The message names the host, never the full address. */
export class OutsideError extends Error {
  constructor(
    message: string,
    readonly why: "slow" | "large",
  ) {
    super(message);
    this.name = "OutsideError";
  }
}

function hostOf(input: RequestInfo | URL) {
  try {
    return new URL(input instanceof Request ? input.url : String(input)).hostname;
  } catch {
    return "the source";
  }
}

/** `fetcher` with a time limit and a size limit. A signal the caller gave still stops the call too. */
export function outside(
  fetcher: Fetch = (input, init) => fetch(input, init),
  limits: OutsideLimits = {},
): Fetch {
  const ms = limits.ms ?? OUTSIDE_MS;
  const bytes = limits.bytes ?? OUTSIDE_BYTES;
  return async (input, init) => {
    const host = hostOf(input);
    const slow = () =>
      new OutsideError(`${host} took longer than ${Math.round(ms / 1000)} s to answer.`, "slow");
    const large = () => new OutsideError(`${host} sent more than a Connector reads.`, "large");
    const timer = AbortSignal.timeout(ms);
    const given = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const signal = given ? AbortSignal.any([timer, given]) : timer;
    let response: Response;
    try {
      response = await fetcher(input, { ...init, signal });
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
    return new Response(counted, response);
  };
}
