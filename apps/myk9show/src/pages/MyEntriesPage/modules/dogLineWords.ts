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

import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import { STATE_WORDS } from './classRowStatusText';
import { deriveDogChip } from './myShowDogState';
import { settledLifecycleKind } from './myShowLifecycle';
import { isAwaitingReviewClass, isWaitlistPlace } from './showReviewCounts';

export interface MyShowDogLine {
  dogId: string;
  dogName: string;
  /** The dog's one status word, the same the dog card's chip says. */
  status: string;
  /** Every class in order, each with its own word only where the dog's classes differ. */
  classes: { id: string; name: string; word?: string | undefined }[];
}

/** The line's classes as one comma list: "Container Novice A, Interior Novice A (withdrawn)". */
export function dogLineClassText(line: Pick<MyShowDogLine, 'classes'>): string {
  return line.classes.map(cls => (cls.word ? `${cls.name} (${cls.word})` : cls.name)).join(', ');
}

/** The word a class says for itself, or `undefined` for an ordinary entered class. */
export function dogLineClassWord(cls: MyShowClass): string | undefined {
  const settled = settledLifecycleKind(cls);
  if (settled === 'absent') return 'absent';
  if (settled === 'not_accepted') return STATE_WORDS['not-accepted']?.text;
  if (settled) return STATE_WORDS[settled]?.text;
  if (cls.checkInStatus === 'pulled') return STATE_WORDS.pulled?.text;
  if (isWaitlistPlace(cls)) return 'waitlisted';
  if (isAwaitingReviewClass(cls)) return 'pending review';
  return undefined;
}

export function buildDogLine(dog: MyShowDog, isShowCancelled: boolean): MyShowDogLine {
  const words = dog.classes.map(dogLineClassWord);
  const allAgree = words.every(word => word === words[0]);
  const classes = dog.classes.map((cls, index) => ({
    id: cls.id,
    name: cls.name,
    word: allAgree ? undefined : words[index],
  }));
  return {
    dogId: dog.dogId,
    dogName: dog.dogName,
    status: deriveDogChip(dog, { isPastShow: false, isShowCancelled }).label,
    classes,
  };
}
