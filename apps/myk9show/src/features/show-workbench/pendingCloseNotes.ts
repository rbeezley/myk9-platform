import type { ClosedOpenLine } from './showCloseNotes';

/**
 * MYK9-3190 (S7): a retryable copy of "what was still open" for a show that was closed. The note
 * itself needs a connection (staff-only table, not replicated), but the close does not, so the
 * list is kept on this device until the server has it. Storage that is unavailable or full only
 * loses the copy; closing never depends on it.
 */
const STORAGE_KEY = 'myk9.pendingCloseNotes.v1';

type Store = Record<string, ClosedOpenLine[]>;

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
    // No room or no storage: the close already worked; only the retry copy is lost.
  }
}

export function queuePendingCloseNote(showId: string, lines: readonly ClosedOpenLine[]) {
  writeStore({ ...readStore(), [showId]: [...lines] });
}

/** The unsent list for a show, or null when nothing waits. */
export function readPendingCloseNote(showId: string): ClosedOpenLine[] | null {
  return readStore()[showId] ?? null;
}

export function clearPendingCloseNote(showId: string) {
  const { [showId]: _removed, ...rest } = readStore();
  writeStore(rest);
}
