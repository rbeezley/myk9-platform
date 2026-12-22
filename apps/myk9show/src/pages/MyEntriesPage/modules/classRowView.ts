/**
 * How one class row names its class: when it runs, and the order narrowed to the dog that owns
 * it. Shared by the My Shows row and the show page row (MYK9-3365).
 *
 * @module MyEntriesPage/modules/classRowView
 */

import { formatTrialLabel } from '@myk9/core';
import { paidAsFromRow } from '@/features/payments/pullOutMoney';
import { formatWeekdayMonthDay } from '@/lib/format/dates';
import { formatStartTime } from '@/components/schedule/schedule-timeline.utils';
import { findOwningDog, toDogEntryView } from './myEntryDogView';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import type { LeaveClassTarget, MyEntry } from './my-entries-types';

export function classRowWhen(cls: MyShowClass, showTrialNumber: boolean) {
  const startTime = formatStartTime(cls.startTime ?? null);
  // Day and time lead the row so two classes with the same name on different days or times are
  // told apart without reading further (MYK9-2988). A missing time is simply absent, never "TBD".
  const when = [cls.trialDate ? formatWeekdayMonthDay(cls.trialDate) : null, startTime].filter(
    (part): part is string => Boolean(part)
  );
  const timeNotPosted = Boolean(cls.trialDate) && !startTime;
  const trialLabel =
    showTrialNumber && (cls.trialName || cls.trialNumber)
      ? formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
      : null;
  // The same discriminator the row already shows. Two trials of one show can
  // run a class with the SAME display name, which is why RemoveFromClassDialog
  // keys its body on the class id — but the destructive control and all three
  // of the chooser's steps were naming the class by that ambiguous string
  // alone, so a screen-reader user got two identical buttons.
  const classWhen = [when[0] ?? null, trialLabel].filter(Boolean).join(' · ');
  return { when, timeNotPosted, trialLabel, classWhen };
}

/**
 * The order seen as the dog that owns this class row: the check-in dialog, its Pull toast and
 * the result card name that dog and its armband. The order's own `dogName` / `armband` mirror
 * its FIRST dog, so a second dog's card read the first dog's number (MYK9-2776).
 */
export function asDogOrder(order: MyEntry | undefined, classRowId: string): MyEntry | undefined {
  const dog = order ? findOwningDog(order, classRowId) : undefined;
  return order && dog ? toDogEntryView(order, dog) : order;
}

/**
 * The editor opens on THIS dog's slice of the order and, when the row maps to one of its classes,
 * only that class, so a second dog or a same-named class is never edited by mistake (MYK9-3180).
 */
export function classScopedView(dogOrder: MyEntry, classRowId: string): MyEntry {
  const own = dogOrder.classes.filter(c => c.id === classRowId);
  // The entry id follows the class row too: presence and history key on it.
  return own[0] ? { ...dogOrder, id: own[0].id, classes: own } : dogOrder;
}

/** What the leave-class dialog needs to know about one row. */
export function leaveClassTarget(
  dog: MyShowDog,
  cls: MyShowClass,
  classWhen: string,
  showId: string
): LeaveClassTarget {
  return {
    classId: cls.id,
    className: cls.name,
    // The row's own "when" column, carried so the chooser can tell two same-named classes apart.
    classWhen,
    dogName: dog.dogName,
    dogId: dog.dogId,
    dogCardId: dog.id,
    showId,
    entryFee: cls.fee,
    // The RECONCILED status and the recorded method, as the card's own badge reads them.
    paidAs: paidAsFromRow({
      paymentStatus: cls.paymentStatus,
      paymentMethod: cls.paymentMethod,
    }),
  };
}
