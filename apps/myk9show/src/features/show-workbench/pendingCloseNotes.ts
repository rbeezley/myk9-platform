import { useSyncExternalStore } from 'react';
import { saveClosedOpenLines } from '@/services/database/showCloseNotes';
import type { ClosedOpenLine } from './showCloseNotes';

/**
 * MYK9-3190 (S7): a retryable copy of "what was still open" for a show that was closed. The note
 * itself needs a connection (staff-only table, not replicated), but the close does not, so the
 * list is kept until the server has it: in memory (always) and in localStorage (survives a
 * reload; may be blocked or full, which only loses that half).
 *
 * Everything is keyed by show id, and there is one sender per show at a time, so a list can never
 * be written to another show or sent twice at once.
 */
const STORAGE_KEY = 'myk9.pendingCloseNotes.v1';

type Store = Record<string, ClosedOpenLine[]>;

const memory = new Map<string, ClosedOpenLine[]>();
const sending = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function changed() {
  version += 1;
  listeners.forEach(listener => listener());
}

function readStore(): Store {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Store) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // No room or no storage: the close already worked; the in-memory copy still retries.
  }
}

export function queuePendingCloseNote(showId: string, lines: readonly ClosedOpenLine[]) {
  memory.set(showId, [...lines]);
  writeStore({ ...readStore(), [showId]: [...lines] });
  changed();
}

/** The unsent list for a show, or null when nothing waits. */
export function readPendingCloseNote(showId: string): ClosedOpenLine[] | null {
  return memory.get(showId) ?? readStore()[showId] ?? null;
}

export function clearPendingCloseNote(showId: string) {
  memory.delete(showId);
  const { [showId]: _removed, ...rest } = readStore();
  writeStore(rest);
  changed();
}

/**
 * Sends a show's unsent list. True when nothing is left to send (including a send already in
 * flight, which reports for itself); false when the server could not be reached and the list stays.
 */
export async function flushPendingCloseNote(showId: string): Promise<boolean> {
  const lines = readPendingCloseNote(showId);
  if (!lines || sending.has(showId)) return true;
  sending.add(showId);
  changed();
  try {
    await saveClosedOpenLines(showId, lines);
    clearPendingCloseNote(showId);
    return true;
  } catch {
    return false;
  } finally {
    sending.delete(showId);
    changed();
  }
}

/** Re-renders when any show's list or send state changes; reads are for the given show. */
export function usePendingCloseNote(showId: string) {
  useSyncExternalStore(
    listener => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => version
  );
  return { lines: readPendingCloseNote(showId), sending: sending.has(showId) };
}
