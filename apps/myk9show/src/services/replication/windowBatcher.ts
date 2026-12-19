/**
 * MYK9-3232: requests that arrive together share one round trip.
 *
 * A show syncs one trial at a time, so ten trials sent ten identical-shaped reads within a few
 * milliseconds. A batcher holds each request for a short window while another pass is still
 * running, then hands every waiting request to one `runBatch` call, which answers each by
 * position. A lone request (every pass on a steady device) runs at once with no wait.
 */

/** How long the first waiting request holds for siblings before the batch runs. */
export const WINDOW_BATCH_MS = 40;
/** A batch this large runs at once, so one request never carries an unbounded id list. */
export const WINDOW_BATCH_MAX = 40;

interface Waiting<Req, Res> {
  req: Req;
  resolve: (value: Res) => void;
  reject: (error: unknown) => void;
}

export function createWindowBatcher<Req, Res>(
  runBatch: (reqs: Req[]) => Promise<Res[]>,
  othersRunning: () => boolean,
  windowMs: number = WINDOW_BATCH_MS
): (req: Req) => Promise<Res> {
  let waiting: Waiting<Req, Res>[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    const batch = waiting;
    waiting = [];
    if (batch.length === 0) return;
    runBatch(batch.map(entry => entry.req)).then(
      results => batch.forEach((entry, index) => entry.resolve(results[index] as Res)),
      error => batch.forEach(entry => entry.reject(error))
    );
  };

  return req => {
    if (waiting.length === 0 && !othersRunning())
      return runBatch([req]).then(([res]) => res as Res);
    return new Promise<Res>((resolve, reject) => {
      waiting.push({ req, resolve, reject });
      if (waiting.length >= WINDOW_BATCH_MAX) flush();
      else timer ??= setTimeout(flush, windowMs);
    });
  };
}
