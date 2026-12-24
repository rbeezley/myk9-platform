/**
 * The words of one dog line in an opened upcoming show row (MYK9-3433 step 4b):
 * the dog's one status word, and its classes as a single comma list.
 *
 * A class carries its own word only when the dog's classes do not all say the
 * same thing: "Container Novice A, Interior Novice A (withdrawn)". When every
 * class agrees, the dog's status word already says it once.
 *
 * Words come from the vocabulary the class rows use (`STATE_WORDS`) and the
 * show status line ("pending review"), never a second set.
 *
 * @module MyEntriesPage/modules/dogLineWords
 */

import { EntryStatus } from '@/types/show-registration-types';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { classRowWhen } from './classRowView';
import { declinedClassChangeReason } from './changeClassRow';
import { STATE_WORDS } from './classRowStatusText';
import { deriveDogChip } from './myShowDogState';
import { settledLifecycleKind } from './myShowLifecycle';
import { isAwaitingReviewClass, isWaitlistPlace } from './showReviewCounts';

export interface MyShowDogLine {
  dogId: string;
  dogName: string;
  /** The dog's one status word, the same the dog card's chip says. */
  status: string;
  /**
   * Every class in order. `when` (day and trial) is set only where the dog has the same class
   * name twice; `word` only where the classes differ or the dog's status does not say it.
   */
  classes: { id: string; name: string; when?: string | undefined; word?: string | undefined }[];
}

type LineClass = MyShowDogLine['classes'][number];

/** What follows a class name in brackets: its day and trial when repeated, then its word. */
export function dogLineClassNotes(cls: Pick<LineClass, 'when' | 'word'>): string {
  return [cls.when, cls.word].filter(Boolean).join(', ');
}

/** The class as the line names it, without its word: "Container Novice A (Sat, Feb 7 · Trial 1)". */
export function dogLineClassName(cls: Pick<LineClass, 'name' | 'when'>): string {
  return cls.when ? `${cls.name} (${cls.when})` : cls.name;
}

/** The line's classes as one comma list: "Container Novice A, Interior Novice A (withdrawn)". */
export function dogLineClassText(line: Pick<MyShowDogLine, 'classes'>): string {
  return line.classes
    .map(cls => {
      const notes = dogLineClassNotes(cls);
      return notes ? `${cls.name} (${notes})` : cls.name;
    })
    .join(', ');
}

/**
 * The word a class says for itself, or `undefined` for an ordinary entered class. On a finished
 * show an unresolved entry is "review incomplete", as the dog's status says.
 */
export function dogLineClassWord(cls: MyShowClass, isPastShow = false): string | undefined {
  const settled = settledLifecycleKind(cls);
  if (settled === 'absent') return 'absent';
  if (settled === 'not_accepted') return STATE_WORDS['not-accepted']?.text;
  if (settled) return STATE_WORDS[settled]?.text;
  if (cls.checkInStatus === 'pulled') return STATE_WORDS.pulled?.text;
  // Before the broader predicates: an open offer needs payment, and a change request waits on
  // the secretary for a different reason than a new entry does.
  if (cls.isOpenWaitlistOffer) return 'payment needed';
  if (cls.entryStatus === EntryStatus.MOVE_UP_REQUESTED) return 'change requested';
  // A declined request returns the entry to accepted; the decision stays visible, as on the row.
  if (declinedClassChangeReason(cls.entryStatus, cls.specialRequests) !== null) {
    return 'class change declined';
  }
  if (isWaitlistPlace(cls)) return 'waitlisted';
  if (isAwaitingReviewClass(cls)) return isPastShow ? 'review incomplete' : 'pending review';
  return undefined;
}

export function buildDogLine(
  dog: MyShowDog,
  isShowCancelled: boolean,
  isPastShow = false
): MyShowDogLine {
  const status = deriveDogChip(dog, { isPastShow, isShowCancelled }).label;
  const words = dog.classes.map(cls => dogLineClassWord(cls, isPastShow));
  // One word for every class says it once, but only when the dog's status already says it.
  const first = words[0];
  const saidByStatus =
    words.every(word => word === first) &&
    (first === undefined || first.toLowerCase() === status.toLowerCase());
  const nameCounts = new Map<string, number>();
  for (const cls of dog.classes) nameCounts.set(cls.name, (nameCounts.get(cls.name) ?? 0) + 1);
  const classes = dog.classes.map((cls, index) => ({
    id: cls.id,
    name: cls.name,
    when:
      (nameCounts.get(cls.name) ?? 0) > 1
        ? classRowWhen(cls, true).classWhen || undefined
        : undefined,
    word: saidByStatus ? undefined : words[index],
  }));
  return { dogId: dog.dogId, dogName: dog.dogName, status, classes };
}
