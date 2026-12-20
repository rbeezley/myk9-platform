import { asBackgroundRead } from '@/services/database/requestScheduler/backgroundRead';
import { supabase } from '@/services/database/supabaseClient';
import { logger } from '@/services/LoggingService';
import type { Message, MessageThread } from '@/features/messages/types';
import type { DbMessage, DbPerson, DbThread, MessageState } from './messageStore.types';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- rows not yet in generated types
const db = supabase.from.bind(supabase) as (table: string) => any;

/** The API caps a read at `max_rows` (1000, supabase/config.toml); a full page means more. */
const PAGE_SIZE = 1000;
/** Ids per `in (...)` filter, to keep the request URL short. */
const ID_CHUNK = 100;
/** Shows per batched read; a secretary managing 19 shows reads them as one. */
export const SHOW_BATCH = 25;

type Page<T> = PromiseLike<{ data: T[] | null; error: Error | null }>;

/** Reads every page of one query. Returns null once the caller no longer owns the read. */
export async function readAllPages<T>(
  page: (from: number, to: number) => Page<T>,
  isCurrent: () => boolean
): Promise<T[] | null> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await page(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!isCurrent()) return null;
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let start = 0; start < items.length; start += size)
    out.push(items.slice(start, start + size));
  return out;
}

/**
 * Display names of the senders in the given threads, through the RPC scoped to threads the caller
 * may read (an exhibitor cannot read the secretary's people row). Display-only: a failed lookup
 * returns an empty map, never an error, so the messages themselves still load.
 */
export async function fetchSenderNames(threadIds: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (threadIds.length === 0) return names;
  try {
    const { data } = await supabase.rpc('get_message_sender_names', {
      p_thread_ids: [...threadIds],
    });
    for (const row of data ?? []) if (row.sender_name) names.set(row.sender_id, row.sender_name);
  } catch (err) {
    logger.error('Failed to fetch sender names:', 'messages', { data: err });
  }
  return names;
}

/** Sender names already resolved on this device, keyed by sender id. */
export function knownSenderNames(
  messagesByThread: Readonly<Record<string, readonly Message[]>>
): Map<string, string> {
  const names = new Map<string, string>();
  for (const messages of Object.values(messagesByThread)) {
    for (const m of messages) if (m.sender_name) names.set(m.sender_id, m.sender_name);
  }
  return names;
}

/**
 * Names for freshly read live messages. A live reply carries no sender name: reuse names already
 * resolved on this device and ask the server once only for senders not seen yet.
 */
export async function liveSenderNames(
  rows: readonly DbMessage[],
  messagesByThread: Readonly<Record<string, readonly Message[]>>,
  currentUserId: string | null
): Promise<Map<string, string>> {
  const names = knownSenderNames(messagesByThread);
  const unnamed = rows.filter(r => r.sender_id !== currentUserId && !names.has(r.sender_id));
  if (unnamed.length > 0) {
    const fetched = await fetchSenderNames([...new Set(unnamed.map(r => r.thread_id))]);
    for (const [id, name] of fetched) names.set(id, name);
  }
  return names;
}

export interface ShowMessageReads {
  threads: DbThread[];
  people: Map<string, string>;
  messages: DbMessage[];
}

/**
 * Reads the threads, participant names and message history of a set of shows with one request per
 * step (not per show): threads for the whole set, then people and messages in id chunks, each
 * paged past the API row limit. Returns null if the caller stopped owning the read midway.
 */
export async function readShowMessages(
  showIds: readonly string[],
  isCurrent: () => boolean,
  lane: 'screen' | 'background' = 'background'
): Promise<ShowMessageReads | null> {
  // A chat the user is opening waits on this read; the preload behind it does not.
  const tagRead = <Q>(query: Q): Q => (lane === 'background' ? asBackgroundRead(query) : query);
  const threads = await readAllPages<DbThread>(
    (from, to) =>
      tagRead(
        db('show_message_threads')
          .select('id, show_id, participant_id, last_message_at, created_at')
          .in('show_id', showIds)
      )
        .order('last_message_at', { ascending: false })
        .order('id')
        .range(from, to),
    isCurrent
  );
  if (!threads) return null;

  const people = new Map<string, string>();
  const participantIds = [...new Set(threads.map(row => row.participant_id))];
  for (const ids of chunks(participantIds, ID_CHUNK)) {
    // Names are display-only: a failed read leaves the thread unnamed rather than failing the load.
    const { data } = (await tagRead(
      db('people').select('auth_user_id, first_name, last_name').in('auth_user_id', ids)
    )) as { data: DbPerson[] | null };
    if (!isCurrent()) return null;
    for (const p of data ?? []) people.set(p.auth_user_id, `${p.first_name} ${p.last_name}`.trim());
  }

  const messages: DbMessage[] = [];
  for (const ids of chunks(
    threads.map(row => row.id),
    ID_CHUNK
  )) {
    const rows = await readAllPages<DbMessage>(
      (from, to) =>
        tagRead(
          db('show_messages')
            .select('id, show_id, thread_id, sender_id, body, group_label, read_at, created_at')
            .in('thread_id', ids)
        )
          .order('created_at', { ascending: true })
          .order('id')
          .range(from, to),
      isCurrent
    );
    if (!rows) return null;
    messages.push(...rows);
  }
  return { threads, people, messages };
}

/** Folds a batch read into the store: the read shows are replaced, other shows are untouched. */
export function applyShowMessages(
  state: Pick<MessageState, 'threads' | 'messagesByThread' | 'currentUserId'>,
  showIds: ReadonlySet<string>,
  reads: ShowMessageReads
): Pick<MessageState, 'threads' | 'messagesByThread'> {
  // A reconnect re-reads every message without names: keep the ones already resolved here.
  const names = knownSenderNames(state.messagesByThread);
  const byThread = new Map<string, Message[]>();
  for (const row of reads.messages) {
    const list = byThread.get(row.thread_id) ?? [];
    const name = names.get(row.sender_id);
    list.push((name === undefined ? row : { ...row, sender_name: name }) as Message);
    byThread.set(row.thread_id, list);
  }
  const threads: MessageThread[] = reads.threads.map(row => {
    const messages = byThread.get(row.id) ?? [];
    const lastMessage = messages[messages.length - 1];
    const thread: MessageThread = {
      id: row.id,
      show_id: row.show_id,
      participant_id: row.participant_id,
      last_message_at: row.last_message_at,
      created_at: row.created_at,
      unread_count: messages.filter(
        message => message.read_at === null && message.sender_id !== state.currentUserId
      ).length,
    };
    const name = reads.people.get(row.participant_id);
    if (name !== undefined) thread.participant_name = name;
    if (lastMessage?.body) thread.last_message_preview = lastMessage.body.substring(0, 100);
    return thread;
  });

  const messagesByThread = { ...state.messagesByThread };
  for (const [threadId, messages] of byThread) {
    // Union by id: a live message that landed while this read was in flight is kept.
    const merged = new Map(messages.map(m => [m.id, m]));
    for (const live of state.messagesByThread[threadId] ?? []) {
      if (!merged.has(live.id)) merged.set(live.id, live);
    }
    messagesByThread[threadId] = [...merged.values()].sort((a, b) =>
      a.created_at.localeCompare(b.created_at)
    );
  }
  return {
    threads: [...state.threads.filter(t => !showIds.has(t.show_id)), ...threads],
    messagesByThread,
  };
}
