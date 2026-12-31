/**
 * How the My Shows order choosers name each order (MYK9-3880).
 *
 * Every class carries its day and trial, because one dog can hold the same class
 * in two trials. Orders that still read the same add the time entered, then a
 * number, so no two choices ever share a name.
 *
 * @module MyEntriesPage/modules/orderChoiceLabel
 */

import { formatTrialLabel } from '@myk9/core';
import { formatShortCalendarDate, formatTime, formatWeekdayMonthDay } from '@/lib/format/dates';
import type { EntryClass, MyEntry } from './my-entries-types';

export interface OrderChoiceLabel {
  /** Every dog the order covers, in card order. */
  dogs: string;
  /** One line per distinct class, day and trial. Empty while classes are still arriving. */
  classLines: string[];
  /** "entered Sep 16", with a time or number only when another order reads the same. */
  entered: string;
  /** The whole label on one line, for the button's accessible name. */
  name: string;
}

function classLine(cls: EntryClass): string {
  if (!cls.name) return '';
  return [
    cls.name,
    cls.trialDate ? formatWeekdayMonthDay(cls.trialDate) : '',
    cls.trialName || cls.trialNumber
      ? formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function classLines(order: MyEntry): string[] {
  const lines =
    order.dogs.length > 1
      ? order.dogs.flatMap(dog =>
          dog.classes.map(cls => {
            const line = classLine(cls);
            return line && `${dog.dogName}: ${line}`;
          })
        )
      : order.classes.map(classLine);
  return [...new Set(lines.filter(Boolean))];
}

function toLabel(dogs: string, lines: string[], entered: string): OrderChoiceLabel {
  const name = [dogs, lines.join('; '), entered].filter(Boolean).join(' · ');
  return { dogs, classLines: lines, entered, name };
}

/** How many labels share each name. */
function countNames(labels: OrderChoiceLabel[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { name } of labels) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

/** One label per order, in the order given, with every `name` different. */
export function orderChoiceLabels(orders: MyEntry[]): OrderChoiceLabel[] {
  const plain = orders.map(order => {
    const dogs =
      order.dogs.length > 0 ? order.dogs.map(dog => dog.dogName).join(', ') : order.dogName;
    const entered = `entered ${formatShortCalendarDate(order.submittedAt)}`;
    return toLabel(dogs, classLines(order), entered);
  });

  const plainCounts = countNames(plain);
  const timed = plain.map((label, i) =>
    (plainCounts.get(label.name) ?? 0) > 1
      ? toLabel(
          label.dogs,
          label.classLines,
          `${label.entered}, ${formatTime(orders[i].submittedAt)}`
        )
      : label
  );

  const timedCounts = countNames(timed);
  const seen = new Map<string, number>();
  return timed.map(label => {
    const total = timedCounts.get(label.name) ?? 0;
    if (total < 2) return label;
    const position = (seen.get(label.name) ?? 0) + 1;
    seen.set(label.name, position);
    return toLabel(label.dogs, label.classLines, `${label.entered} (${position} of ${total})`);
  });
}
