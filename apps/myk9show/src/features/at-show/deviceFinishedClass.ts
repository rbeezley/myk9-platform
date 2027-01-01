/**
 * A class this phone finished while its scores wait to be sent (MYK9-3796).
 *
 * INTENT (owner decision 2026-12-31): it reads Completed at once, with the scores still shown as
 * not sent. Nothing is written for that. The server completes the class from the scores it
 * accepts, so a queued completion could only collide with a download that lands part way through
 * them and ask the judge to choose between two copies of "done". And because nothing is stored, a
 * score that is refused or removed puts the class back by itself.
 *
 * Nothing is remembered either (owner decision 2027-01-01): once the scores are sent the class
 * reads whatever the phone's row says, which may be In progress until it is downloaded again.
 *
 * A status set by hand is outside this: the server never completes such a class from its scores.
 */
import { UNSENT_WORK_REFRESH_EVENTS } from '@/hooks/useUnsentWork';
import { countEntryAccounting } from '@/features/_shared/entryAccounting';
import { replicatedEntriesTable } from '@/services/replication';
import { readDeviceUnsentWork } from '@/services/replication/unsentWork';
import { isCancelledClassStatus } from './ringsideClassStatusMap';
import { classScoreQueueFrom } from './useQueuedScoresByClass';

export interface DeviceFinishClass {
  classStatus?: string | undefined;
  statusSource?: string | undefined;
}

export interface DeviceFinishFacts {
  expected: number;
  accounted: number;
  /** This class's scores still to send, refused ones included. */
  waiting: number;
  /** Of those, the ones the server refused: they will not send on their own. */
  refused: number;
}

/** The queue can change (sent, refused) without either replica changing: read again when it does. */
export function subscribeDeviceFinish(listener: () => void): () => void {
  for (const name of UNSENT_WORK_REFRESH_EVENTS) window.addEventListener(name, listener);
  return () => {
    for (const name of UNSENT_WORK_REFRESH_EVENTS) window.removeEventListener(name, listener);
  };
}

export function isFinishedOnDevice(cls: DeviceFinishClass, facts: DeviceFinishFacts): boolean {
  return (
    cls.statusSource !== 'manual' &&
    !isCancelledClassStatus(cls.classStatus) &&
    facts.expected > 0 &&
    facts.accounted === facts.expected &&
    facts.waiting > 0 &&
    facts.refused === 0
  );
}

async function readDeviceFinish(cls: DeviceFinishClass & { id: string }): Promise<boolean> {
  if (cls.statusSource === 'manual') return false;
  try {
    // The queue first: almost always it is empty, and then the class is not read at all.
    const { scores } = await readDeviceUnsentWork();
    if (scores.length === 0) return false;
    const entries = await replicatedEntriesTable.getEntriesByClass(cls.id);
    const { queued, refused } = classScoreQueueFrom(
      scores,
      new Map(entries.map(entry => [entry.id, cls.id]))
    );
    const { expected, accounted } = countEntryAccounting(entries);
    return isFinishedOnDevice(cls, {
      expected,
      accounted,
      waiting: queued.get(cls.id) ?? 0,
      refused: refused.get(cls.id) ?? 0,
    });
  } catch {
    // Unreadable: treat it as not finished, so the completion is sent as it always was.
    return false;
  }
}

/** The class as the ringside screens show it. A copy: the stored row is never changed. */
export async function withDeviceFinish<T extends DeviceFinishClass & { id: string }>(
  cls: T
): Promise<T & { finishedOnDevice?: true }> {
  if (!(await readDeviceFinish(cls))) return cls;
  return { ...cls, classStatus: 'completed', ringPhase: null, finishedOnDevice: true };
}
