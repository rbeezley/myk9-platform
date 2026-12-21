/**
 * The Today panel's check-in runner (MYK9-3294): which dogs a batch holds, and, for each dog
 * whose last attempt did not fully go through, which classes that attempt covered. Writes go
 * through the page's one day check-in.
 *
 * @module MyEntriesPage/modules/useTodayCheckIn
 */

import { useCallback, useRef, useState } from 'react';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import type { TodayDog } from './myShowsToday';

/** Resolves true when every class it was given was checked in. */
export type TodayCheckInHandler = (dog: MyShowDog, classes: MyShowClass[]) => Promise<boolean>;

export interface TodayCheckInState {
  /** Dog keys the batch in flight still holds, reserved before its first write. */
  busy: ReadonlySet<string>;
  /** Per dog key: class row ids an attempt covered that did not all go through. */
  failed: ReadonlyMap<string, ReadonlySet<string>>;
  run: (targets: ReadonlyArray<{ dog: TodayDog; classes: MyShowClass[] }>) => Promise<void>;
}

/**
 * The classes "Try again" may write: only those a failed attempt covered that are still open
 * now. Classes that went through, or that closed since, drop out; nothing new is added.
 */
export function retryClasses(dog: TodayDog, state: TodayCheckInState): MyShowClass[] {
  const attempted = state.failed.get(dog.key);
  if (!attempted) return [];
  return dog.targets.filter(cls => attempted.has(cls.id));
}

function updateFailed(
  prev: ReadonlyMap<string, ReadonlySet<string>>,
  key: string,
  ids: readonly string[],
  ok: boolean
): Map<string, ReadonlySet<string>> {
  const next = new Map(prev);
  const ids0 = new Set(prev.get(key) ?? []);
  for (const id of ids) {
    if (ok) ids0.delete(id);
    else ids0.add(id);
  }
  if (ids0.size > 0) next.set(key, ids0);
  else next.delete(key);
  return next;
}

/**
 * One batch at a time, one dog at a time in order, so writes never interleave. Every dog in a
 * batch is reserved before the first write, so no queued dog can be tapped meanwhile.
 */
export function useTodayCheckIn(onCheckIn: TodayCheckInHandler): TodayCheckInState {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  const inFlight = useRef(false);
  const run = useCallback<TodayCheckInState['run']>(
    async targets => {
      const batch = targets.filter(target => target.classes.length > 0);
      if (inFlight.current || batch.length === 0) return;
      inFlight.current = true;
      setBusy(new Set(batch.map(target => target.dog.key)));
      try {
        for (const { dog, classes } of batch) {
          let ok = false;
          try {
            ok = await onCheckIn(dog.dog, classes);
          } finally {
            const ids = classes.map(cls => cls.id);
            setFailed(prev => updateFailed(prev, dog.key, ids, ok));
            setBusy(prev => {
              const next = new Set(prev);
              next.delete(dog.key);
              return next;
            });
          }
        }
      } finally {
        inFlight.current = false;
        setBusy(new Set());
      }
    },
    [onCheckIn]
  );
  return { busy, failed, run };
}
