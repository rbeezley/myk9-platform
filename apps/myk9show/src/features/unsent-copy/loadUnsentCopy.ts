/**
 * Load a saved copy of unsent work back into this laptop (MYK9-3169).
 *
 * Only scores, check-ins and run order are replayed: `entries` UPDATEs that went through the
 * ringside RPC and touch only its columns. Each one is written through the entries table's own
 * write path (`updateEntryWith`), so the cached row, its base copy and the queue entry are
 * written together and conflicts, refusals and offline display behave as for a live edit.
 * A change whose values the row already holds is skipped, so loading a file twice, or after the
 * changes were sent, queues nothing. Everything else in the file is counted and left in it.
 */
import {
  RINGSIDE_RPC_COLUMNS,
  RINGSIDE_RPC_FUNCTION,
  toSnakeCase,
} from '@/services/replication/ringsideEntryRpc';
import {
  entryToSupabaseRow,
  rowToEntry,
  type EntryRow,
  type ReplicatedEntry,
} from '@/services/replication/ReplicatedEntriesTable.mapper';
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
  updateEntryWith(
    entryId: string,
    build: (current: ReplicatedEntry) => Partial<ReplicatedEntry> | null
  ): Promise<string | null>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The entry keys that must change for `current` to hold `fields`; empty when it already does. */
export function entryUpdatesFor(
  current: ReplicatedEntry,
  fields: Record<string, unknown>
): Partial<ReplicatedEntry> {
  const wanted = rowToEntry({ ...entryToSupabaseRow(current), ...fields } as unknown as EntryRow);
  const columns = new Set(Object.keys(fields));
  const updates: Record<string, unknown> = {};
  for (const key of Object.keys(wanted) as (keyof ReplicatedEntry)[]) {
    if (columns.has(toSnakeCase(key)) && !same(wanted[key], current[key])) {
      updates[key] = wanted[key];
    }
  }
  return updates as Partial<ReplicatedEntry>;
}

export interface LoadSummary {
  loaded: number;
  alreadyHere: number;
  skipped: number;
  failed: number;
}

/** Replay the score and check-in changes of a copy, in the order they were made. */
export async function loadUnsentCopy(
  copy: UnsentWorkCopy,
  writer: EntryWriter
): Promise<LoadSummary> {
  const summary: LoadSummary = { loaded: 0, alreadyHere: 0, skipped: 0, failed: 0 };
  for (const change of copy.changes) {
    const fields = replayableFields(change);
    if (!fields) {
      summary.skipped += 1;
      continue;
    }
    try {
      const queued = await writer.updateEntryWith(change.rowId, current => {
        const updates = entryUpdatesFor(current, fields);
        return Object.keys(updates).length > 0 ? updates : null;
      });
      if (queued) summary.loaded += 1;
      else summary.alreadyHere += 1;
    } catch {
      summary.failed += 1;
    }
  }
  return summary;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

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
  if (s.failed > 0) parts.push(`${s.failed} could not be loaded.`);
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
    return { tone: summary.failed > 0 ? 'problem' : 'ok', text: loadSummaryText(summary) };
  } catch {
    return { tone: 'problem', text: "Couldn't load that file. Try again." };
  }
}
