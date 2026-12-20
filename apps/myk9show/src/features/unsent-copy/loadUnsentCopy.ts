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
} from '@/services/replication/ringsideEntryRpc';
import {
  entryToSupabaseRow,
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

/** Entry keys that hold one column, besides its camelCase name (the mapper reads them in order). */
const ALIASES: Record<string, string[]> = {
  total_score: ['totalScore', 'total_score', 'totalPoints', 'total_points'],
};

const camel = (column: string) =>
  column.replace(/_([a-z0-9])/g, (_m, c: string) => c.toUpperCase());

/** null, undefined and "" read as one value; timestamps compare as instants, not as text. */
function normalise(value: unknown): unknown {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? value : time;
  }
  return value;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(normalise(a)) === JSON.stringify(normalise(b));

/**
 * The entry keys that must change for `current` to hold `fields`; empty when it already does.
 * Values are set under the keys the mapper reads, with an explicit null kept as null (a real
 * clear), and checked against the row the write path will actually serialise: a column it
 * would drop throws, so the change is reported as not loaded rather than sent as a no-op.
 */
export function entryUpdatesFor(
  current: ReplicatedEntry,
  fields: Record<string, unknown>
): Partial<ReplicatedEntry> {
  const stored = entryToSupabaseRow(current);
  const updates: Record<string, unknown> = {};
  for (const [column, value] of Object.entries(fields)) {
    // A column the row does not carry yet is unknown, not null: write it so a clear is not lost.
    if (column in stored && same(stored[column], value)) continue;
    for (const key of ALIASES[column] ?? [camel(column), column]) updates[key] = value;
  }
  if (Object.keys(updates).length === 0) return {};
  const after = entryToSupabaseRow({ ...current, ...updates } as ReplicatedEntry);
  for (const column of Object.keys(fields)) {
    if (!(column in after)) throw new Error(`Column ${column} cannot be loaded`);
  }
  return updates as Partial<ReplicatedEntry>;
}

export interface LoadSummary {
  loaded: number;
  alreadyHere: number;
  skipped: number;
  failed: number;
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
  const summary: LoadSummary = { loaded: 0, alreadyHere: 0, skipped: 0, failed: 0 };
  const byEntry = new Map<string, { fields: Record<string, unknown>; changes: number }>();
  for (const change of copy.changes) {
    const fields = change && typeof change === 'object' ? replayableFields(change) : null;
    if (!fields) {
      summary.skipped += 1;
      continue;
    }
    const net = byEntry.get(change.rowId) ?? { fields: {}, changes: 0 };
    Object.assign(net.fields, fields);
    net.changes += 1;
    byEntry.set(change.rowId, net);
  }
  for (const [entryId, net] of byEntry) {
    try {
      const queued = await writer.updateEntryWith(entryId, current => {
        const updates = entryUpdatesFor(current, net.fields);
        return Object.keys(updates).length > 0 ? updates : null;
      });
      if (queued) summary.loaded += net.changes;
      else summary.alreadyHere += net.changes;
    } catch {
      summary.failed += net.changes;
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
