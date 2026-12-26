/**
 * MYK9-3605: several parts of one screen ask for places in the same instant, each about its own
 * entries. This collects those asks and sends them as one request.
 *
 * The batch leaves on the next timer turn, not at once: the askers' equal-length re-count timers
 * fire one after another, and each must be able to join. Only asks made before the request leaves
 * share it. A later ask never joins a request already in flight, so no asker is handed an answer
 * counted before it asked.
 */

/** `get_my_entry_queue_places` reads only the first 200 ids of a call. */
const QUEUE_PLACES_MAX_IDS = 200;

/**
 * `send` answers any list of entry ids (within the limit). The result resolves to the answers for
 * every id in the batch, one per request sent: the caller picks out its own entries.
 */
export function createQueuePlacesBatch<Answer>(
  send: (ids: string[]) => Promise<Answer>
): (entryIds: readonly string[]) => Promise<Answer[]> {
  let pending: { ids: Set<string>; answers: Promise<Answer[]> } | null = null;

  return entryIds => {
    if (!pending) {
      const ids = new Set<string>();
      const answers = new Promise<void>(resolve => setTimeout(resolve, 0)).then(() => {
        pending = null;
        const all = [...ids].sort();
        const requests: Promise<Answer>[] = [];
        for (let from = 0; from < all.length; from += QUEUE_PLACES_MAX_IDS) {
          requests.push(send(all.slice(from, from + QUEUE_PLACES_MAX_IDS)));
        }
        return Promise.all(requests);
      });
      pending = { ids, answers };
    }
    for (const id of entryIds) pending.ids.add(id);
    return pending.answers;
  };
}
