/**
 * The Today panel's check-in runner (MYK9-3294): which dogs have a write in flight, and which
 * dogs' last attempt did not fully go through. Writes go through the page's one day check-in.
 *
 * @module MyEntriesPage/modules/useTodayCheckIn
 */

import { useCallback, useState } from 'react';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import type { TodayDog } from './myShowsToday';

/** Resolves true when every class it was given was checked in. */
export type TodayCheckInHandler = (dog: MyShowDog, classes: MyShowClass[]) => Promise<boolean>;

export interface TodayCheckInState {
  /** Dog keys with a write in flight. */
  busy: ReadonlySet<string>;
  /** Dog keys whose last attempt did not fully go through. */
  failed: ReadonlySet<string>;
  run: (targets: ReadonlyArray<{ dog: TodayDog; classes: MyShowClass[] }>) => Promise<void>;
}

function withKey(set: ReadonlySet<string>, key: string, on: boolean): Set<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

/** One dog at a time, in order, so a batch for several dogs never interleaves writes. */
export function useTodayCheckIn(onCheckIn: TodayCheckInHandler): TodayCheckInState {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const run = useCallback<TodayCheckInState['run']>(
    async targets => {
      for (const { dog, classes } of targets) {
        if (classes.length === 0) continue;
        setBusy(prev => withKey(prev, dog.key, true));
        let ok = false;
        try {
          ok = await onCheckIn(dog.dog, classes);
        } finally {
          setBusy(prev => withKey(prev, dog.key, false));
          setFailed(prev => withKey(prev, dog.key, !ok));
        }
      }
    },
    [onCheckIn]
  );
  return { busy, failed, run };
}
