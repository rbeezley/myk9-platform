/**
 * Scores on this device that have not reached the server, counted per class
 * (MYK9-1506). Reads the same durable queue and dead letters the header's count
 * reads (`readDeviceUnsentWork`); there is no second queue. MYK9-2011: a score the
 * server refused still counts, so a card never reads as sent while a score sits here.
 *
 * A score is an `entries` write routed through the ringside RPC whose delta marks
 * the entry scored. A class with none is in sync, which is all the card claims: it
 * never infers staleness from elapsed time, so a finished or untouched class cannot
 * read as "outdated".
 */
import { useEffect, useState } from 'react';
import type { PendingMutation } from '@myk9/replication';
import { replicatedEntriesTable } from '@/services/replication';
import { isScoreMutation, readDeviceUnsentWork } from '@/services/replication/unsentWork';
import { UNSENT_WORK_REFRESH_EVENTS as REFRESH_EVENTS } from '@/hooks/useUnsentWork';

const EMPTY: ReadonlyMap<string, number> = new Map();

/** Entry ids with a queued score, one per entry however many times it was re-queued. */
export function queuedScoreEntryIds(mutations: readonly PendingMutation[]): Set<string> {
  const ids = new Set<string>();
  for (const mutation of mutations) {
    if (isScoreMutation(mutation)) ids.add(mutation.rowId);
  }
  return ids;
}

/** Roll queued-score entry ids up to `classId -> count`; entries unknown to the replica are skipped. */
export function countQueuedScoresByClass(
  entryIds: ReadonlySet<string>,
  classIdByEntryId: ReadonlyMap<string, string>
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const entryId of entryIds) {
    const classId = classIdByEntryId.get(entryId);
    if (classId) counts.set(classId, (counts.get(classId) ?? 0) + 1);
  }
  return counts;
}

export interface ClassScoreQueue {
  /** `classId -> scores still on this device` (waiting or refused). */
  queued: ReadonlyMap<string, number>;
  /** `classId -> scores the server refused`: held here, but they will not send on their own. */
  refused: ReadonlyMap<string, number>;
}

const EMPTY_QUEUE: ClassScoreQueue = { queued: EMPTY, refused: EMPTY };

/** The one count of unsent scores, for the card list and for a single class alike. */
export function classScoreQueueFrom(
  scores: Awaited<ReturnType<typeof readDeviceUnsentWork>>['scores'],
  classIdByEntryId: ReadonlyMap<string, string>
): ClassScoreQueue {
  // A refused version a newer score replaced is listed, not counted: nothing is left to send.
  const unsent = scores.filter(s => s.state !== 'superseded');
  return {
    queued: countQueuedScoresByClass(new Set(unsent.map(s => s.entryId)), classIdByEntryId),
    refused: countQueuedScoresByClass(
      new Set(unsent.filter(s => s.state === 'refused').map(s => s.entryId)),
      classIdByEntryId
    ),
  };
}

async function readClassScoreQueue(showId: string): Promise<ClassScoreQueue> {
  const { scores } = await readDeviceUnsentWork();
  if (scores.length === 0) return EMPTY_QUEUE;
  const entries = await replicatedEntriesTable.getEntriesByShow(showId);
  const classIdByEntryId = new Map(
    entries.flatMap(e => (e.classId ? [[e.id, e.classId] as const] : []))
  );
  return classScoreQueueFrom(scores, classIdByEntryId);
}

/** Per-class queued and refused score counts; empty when everything is uploaded. */
export function useClassScoreQueue(showId: string | undefined): ClassScoreQueue {
  const [queue, setQueue] = useState<ClassScoreQueue>(EMPTY_QUEUE);

  useEffect(() => {
    if (!showId) return;
    let cancelled = false;
    const refresh = () => {
      readClassScoreQueue(showId)
        .then(next => {
          if (!cancelled) setQueue(next);
        })
        .catch(() => {
          /* best-effort; keep the last known counts */
        });
    };
    refresh();
    for (const eventName of REFRESH_EVENTS) window.addEventListener(eventName, refresh);
    return () => {
      cancelled = true;
      for (const eventName of REFRESH_EVENTS) window.removeEventListener(eventName, refresh);
    };
  }, [showId]);

  return showId ? queue : EMPTY_QUEUE;
}

/** `classId -> queued score count` for classes with at least one; empty when everything is uploaded. */
export function useQueuedScoresByClass(showId: string | undefined): ReadonlyMap<string, number> {
  return useClassScoreQueue(showId).queued;
}
