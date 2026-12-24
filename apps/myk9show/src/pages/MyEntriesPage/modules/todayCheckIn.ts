import { deriveDayCheckInTargets, isTrialDayToday, type DayCheckInContext } from './dayCheckIn';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { deriveClassRowState } from './myShowDogState';

import type { MyEntry } from './my-entries-types';
import { isOutstandingClass } from './myShowLifecycle';

export function hasRunToday(dog: MyShowDog, now: Date) {
  return dog.classes.some(cls => isTrialDayToday(cls.trialDate, cls.trialTimezone, now));
}

/** Keep the original order within each group, including the order the batch writes. */
export function todayCheckIn(
  dog: MyShowDog,
  ctx: DayCheckInContext,
  allOrders: readonly MyEntry[]
) {
  const today: MyShowClass[] = [];
  const other: MyShowClass[] = [];
  for (const cls of dog.classes) {
    if (isTrialDayToday(cls.trialDate, cls.trialTimezone, ctx.now)) today.push(cls);
    else other.push(cls);
  }
  const { classes: targets } = deriveDayCheckInTargets(dog, ctx);
  // A receipt or status filter can hide other orders for this dog. Never expand the write scope.
  const visible = new Set(today.map(cls => cls.id));
  const partial = allOrders.some(order =>
    order.dogs.some(
      otherDog =>
        otherDog.dogId === dog.dogId &&
        otherDog.classes.some(
          cls =>
            !visible.has(cls.id) &&
            isTrialDayToday(cls.trialDate, cls.trialTimezone, ctx.now) &&
            isOutstandingClass(cls)
        )
    )
  );
  const active = today.filter(isOutstandingClass);
  const checked = active.filter(cls => deriveClassRowState(cls, ctx).kind === 'checked-in').length;
  const count = targets.length;
  const all = !partial && count === active.length && count > 1;
  const label = `Check in ${dog.dogName} for ${all ? 'all ' : ''}${count} ${count === 1 ? 'class' : 'classes'} today`;
  const progress = partial
    ? `${checked} ${checked === 1 ? 'class' : 'classes'} shown`
    : `${checked} of ${active.length}`;
  return {
    targets,
    label,
    classes: [...today, ...other],
    confirmation: checked > 0 ? `Checked in for ${progress} today` : null,
    /** Every class this dog has today is checked in, and no hidden order could say otherwise. */
    allCheckedIn: !partial && active.length > 0 && checked === active.length,
  };
}
