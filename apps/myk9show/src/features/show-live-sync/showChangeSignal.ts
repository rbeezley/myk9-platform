import {
  LIVE_SIGNAL_LEAVE_GRACE_MS,
  subscribeToLiveSignal,
  type LiveSignalStatus,
} from './liveSignalChannel';

export const SHOWDAY_CHANGE_EVENT = 'showday_change';

export type ShowChangeTable = 'entries' | 'classes' | 'paperwork_prints';

export interface ShowChangeSignal {
  table: ShowChangeTable;
  /** Legacy-compatible row identifier used to reset a moved or deleted local class snapshot. */
  id?: string;
  /** Old/new class scopes affected by the advisory change. Missing means legacy/unscoped. */
  classIds?: readonly string[];
}

export type ShowChangeStatus = LiveSignalStatus;
export type ShowChangeListener = (signal: ShowChangeSignal) => void;
export type ShowChangeStatusListener = (status: ShowChangeStatus) => void;

/** How long a show keeps its channel after the last listener leaves. */
export const SHOW_CHANGE_LEAVE_GRACE_MS = LIVE_SIGNAL_LEAVE_GRACE_MS;

export function showChangesTopic(showId: string): string {
  return `show:${showId}:changes`;
}

interface DatabaseShowChangeSignal {
  table: ShowChangeTable;
  class_ids?: string[];
}

function parseDatabaseSignalId(id: string | undefined): Pick<ShowChangeSignal, 'id' | 'classIds'> {
  if (!id) return {};

  const scopePrefix = 'scope:';
  if (id.startsWith(scopePrefix) && id.length > scopePrefix.length) {
    return { classIds: [id.slice(scopePrefix.length)] };
  }

  const reconcilePrefix = 'reconcile:';
  if (id.startsWith(reconcilePrefix) && id.length > reconcilePrefix.length) {
    return { id: id.slice(reconcilePrefix.length) };
  }

  // Older clients accept a plain id but treat the signal as unscoped. Preserve
  // that fallback for legacy payloads instead of interpreting a row id as a reset.
  return {};
}

function parseShowChangeSignal(value: unknown): ShowChangeSignal | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  if (!keys.every(key => key === 'table' || key === 'id' || key === 'class_ids')) return null;
  if (
    record.table !== 'entries' &&
    record.table !== 'classes' &&
    record.table !== 'paperwork_prints'
  ) {
    return null;
  }
  if (record.id !== undefined && typeof record.id !== 'string') return null;
  if (
    record.class_ids !== undefined &&
    (!Array.isArray(record.class_ids) ||
      !record.class_ids.every(classId => typeof classId === 'string'))
  ) {
    return null;
  }

  const databaseSignal = record as unknown as DatabaseShowChangeSignal;
  const parsedId = parseDatabaseSignalId(typeof record.id === 'string' ? record.id : undefined);
  return {
    table: databaseSignal.table,
    ...parsedId,
    ...(databaseSignal.class_ids &&
      databaseSignal.class_ids.length > 0 && { classIds: databaseSignal.class_ids }),
  };
}

/**
 * A show's change topic. The shared live-signal registry owns the channel, so a failed join is
 * removed and backed off like every other topic instead of being retried about every 13 s by the
 * realtime client (MYK9-3230, MYK9-3340). Returns an unsubscribe function.
 */
export function subscribeToShowChanges(
  showId: string,
  listener: ShowChangeListener,
  statusListener?: ShowChangeStatusListener
): () => void {
  return subscribeToLiveSignal(
    showChangesTopic(showId),
    SHOWDAY_CHANGE_EVENT,
    payload => {
      const signal = parseShowChangeSignal(payload);
      if (signal) listener(signal);
    },
    statusListener
  );
}
