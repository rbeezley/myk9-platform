/**
 * Load a saved copy of unsent work back into this laptop (MYK9-3169).
 *
 * Only scores, check-ins and run order are replayed: `entries` UPDATEs that went through the
 * ringside RPC and touch only its columns. Each one is written through the entries table's own
 * write path (`writeSavedRingsideColumns`), so the cached row, its base copy and the queue entry
 * are written together and conflicts, refusals and offline display behave as for a live edit.
 * Safe-only: an entry is restored only while it is still at the server version the copy was
 * made against and has no waiting change; otherwise it is left alone and listed. A row that
 * already holds the saved values queues nothing, so loading twice is harmless. Everything else in the file is counted and left in it.
 */
import {
  RINGSIDE_RPC_COLUMNS,
  RINGSIDE_RPC_FUNCTION,
} from '@/services/replication/ringsideEntryRpc';
import {
  UNSENT_COPY_FORMAT,
  UNSENT_COPY_VERSION,
  type UnsentWorkCopy,
} from '@/services/replication/unsentWorkCopy';
import type { PendingMutation } from '@myk9/replication';
import { replicatedEntriesTable } from '@/services/replication/ReplicatedEntriesTable';

export interface LoadMessage {
  tone: 'ok' | 'problem';
  text: string;
}

export type ParseResult = { ok: true; copy: UnsentWorkCopy } | { ok: false; reason: string };

/** Check the file is a saved copy made by this app, for this account. */
export function parseUnsentCopy(text: string, accountId: string): ParseResult {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'That file is not a saved copy of unsent work.' };
  }
  const copy = value as Partial<UnsentWorkCopy> | null;
  if (
    !copy ||
    copy.format !== UNSENT_COPY_FORMAT ||
    copy.version !== UNSENT_COPY_VERSION ||
    typeof copy.accountId !== 'string' ||
    !Array.isArray(copy.changes)
  ) {
    return { ok: false, reason: 'That file is not a saved copy of unsent work.' };
  }
  if (copy.accountId !== accountId) {
    return {
      ok: false,
      reason: 'That copy was saved under a different account. Sign in as that account to load it.',
    };
  }
  return { ok: true, copy: copy as UnsentWorkCopy };
}

/** The ringside columns a saved change wrote, or null when it is not a score or check-in. */
export function replayableFields(change: PendingMutation): Record<string, unknown> | null {
  if (change.tableName !== 'entries' || change.operation !== 'UPDATE') return null;
  if (change.rpc?.name !== RINGSIDE_RPC_FUNCTION) return null;
  const fields = change.rpc.fields;
  if (!fields || Object.keys(fields).length === 0) return null;
  return Object.keys(fields).every(column => RINGSIDE_RPC_COLUMNS.has(column)) ? fields : null;
}

/** The slice of ReplicatedEntriesTable this needs, so tests can stand in for it. */
export interface EntryWriter {
  writeSavedRingsideColumns(
    entryId: string,
    saved: Record<string, unknown>,
    savedVersion: number | undefined
  ): Promise<'queued' | 'same' | 'newer'>;
}

export interface LoadSummary {
  loaded: number;
  alreadyHere: number;
  skipped: number;
  /** Entries that moved on since the copy was saved; left as they are. */
  newer: number;
  failed: number;
  newerIds: string[];
  failedIds: string[];
}

/**
 * Replay the score and check-in changes of a copy. Changes to one entry are merged first (the
 * later value of a column wins, as it did on the day) and the entry is written once, so a
 * file that holds "checked in" then "completed" never writes the superseded value.
 */
export async function loadUnsentCopy(
  copy: UnsentWorkCopy,
  writer: EntryWriter
): Promise<LoadSummary> {
  const summary: LoadSummary = {
    loaded: 0,
    alreadyHere: 0,
    skipped: 0,
    newer: 0,
    failed: 0,
    newerIds: [],
    failedIds: [],
  };
  const byEntry = new Map<
    string,
    { fields: Record<string, unknown>; changes: number; savedVersion: number | undefined }
  >();
  for (const change of copy.changes) {
    const fields = change && typeof change === 'object' ? replayableFields(change) : null;
    if (!fields) {
      summary.skipped += 1;
      continue;
    }
    // The first saved change was made against the server version the copy must still match.
    const net = byEntry.get(change.rowId) ?? {
      fields: {},
      changes: 0,
      savedVersion: typeof change.serverVersion === 'number' ? change.serverVersion : undefined,
    };
    Object.assign(net.fields, fields);
    net.changes += 1;
    byEntry.set(change.rowId, net);
  }
  for (const [entryId, net] of byEntry) {
    try {
      const result = await writer.writeSavedRingsideColumns(entryId, net.fields, net.savedVersion);
      if (result === 'queued') summary.loaded += net.changes;
      else if (result === 'same') summary.alreadyHere += net.changes;
      else {
        summary.newer += net.changes;
        summary.newerIds.push(entryId);
      }
    } catch {
      summary.failed += net.changes;
      summary.failedIds.push(entryId);
    }
  }
  return summary;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const SHOWN_IDS = 5;

/** Short entry ids so support can find the rows; the rest is counted. */
function idList(ids: string[]): string {
  const shown = ids.slice(0, SHOWN_IDS).map(id => id.slice(0, 8));
  const more = ids.length - shown.length;
  return `entry ${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
}

/** One plain-words line for the secretary. */
export function loadSummaryText(s: LoadSummary): string {
  const parts = [`Loaded ${plural(s.loaded, 'change', 'changes')}.`];
  if (s.alreadyHere > 0)
    parts.push(`${s.alreadyHere} ${s.alreadyHere === 1 ? 'was' : 'were'} already here.`);
  if (s.skipped > 0) {
    parts.push(
      `${s.skipped} ${s.skipped === 1 ? 'was' : 'were'} not scores or check-ins and stay in the file.`
    );
  }
  if (s.newer > 0) {
    parts.push(
      `${s.newer} ${s.newer === 1 ? 'was' : 'were'} not loaded because the entry has changed since the copy was saved (${idList(s.newerIds)}).`
    );
  }
  if (s.failed > 0) {
    parts.push(`${s.failed} could not be loaded (${idList(s.failedIds)}).`);
  }
  return parts.join(' ');
}

/** Read a chosen file and load it for this account; never throws. */
export async function runLoadUnsentCopy(
  file: File,
  accountId: string | null | undefined
): Promise<LoadMessage> {
  if (!accountId) return { tone: 'problem', text: 'Sign in to load a saved copy.' };
  try {
    const parsed = parseUnsentCopy(await file.text(), accountId);
    if (!parsed.ok) return { tone: 'problem', text: parsed.reason };
    const summary = await loadUnsentCopy(parsed.copy, replicatedEntriesTable);
    return {
      tone: summary.failed + summary.newer > 0 ? 'problem' : 'ok',
      text: loadSummaryText(summary),
    };
  } catch {
    return { tone: 'problem', text: "Couldn't load that file. Try again." };
  }
}
