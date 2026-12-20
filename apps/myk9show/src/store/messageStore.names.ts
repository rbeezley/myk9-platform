import type { StoreApi } from 'zustand';
import { chunks, fetchSenderNames, knownSenderNames } from './messageStore.fetch';
import type { MessageState } from './messageStore.types';

/** Threads per name lookup; the RPC reads at most this many. */
const NAME_THREADS = 200;

/**
 * The one place sender names are filled in after messages merge into the store (a batched read, a
 * reconnect recovery, a live reply). The exhibitor cannot read the secretary's people row, so
 * messages arrive unnamed: reuse names already resolved on this device, and ask the server only
 * for senders in the user's OWN threads not seen yet, plus `liveThreadIds` (threads a live signal
 * just changed, in which staff also meet new senders). Bulk hydration stays limited to own threads.
 * Display-only: a failed lookup leaves the names unset.
 */
export async function resolveSenderNames(
  get: StoreApi<MessageState>['getState'],
  set: StoreApi<MessageState>['setState'],
  liveThreadIds: ReadonlySet<string> = new Set()
): Promise<void> {
  const { messagesByThread, threads, currentUserId } = get();
  if (currentUserId === null) return;
  const names = knownSenderNames(messagesByThread);
  const needLookup = threads
    .filter(t => t.participant_id === currentUserId || liveThreadIds.has(t.id))
    .map(t => t.id)
    .filter(id =>
      (messagesByThread[id] ?? []).some(
        m => m.sender_id !== currentUserId && !m.id.startsWith('temp-') && !names.has(m.sender_id)
      )
    );
  for (const ids of chunks(needLookup, NAME_THREADS)) {
    for (const [senderId, name] of await fetchSenderNames(ids)) names.set(senderId, name);
  }
  if (names.size === 0) return;
  set(state => {
    const next: MessageState['messagesByThread'] = {};
    let changed = false;
    for (const [threadId, messages] of Object.entries(state.messagesByThread)) {
      next[threadId] = messages.map(m => {
        const name = m.sender_name === undefined ? names.get(m.sender_id) : undefined;
        if (name === undefined) return m;
        changed = true;
        return { ...m, sender_name: name };
      });
    }
    return changed ? { messagesByThread: next } : state;
  });
}
