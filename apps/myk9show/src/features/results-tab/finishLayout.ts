import type { FinishListItem } from '@/features/show-closeout/finishList';

import type { FinishStage } from './finishStage';

/**
 * How the Finish tab lays out the Finish list (MYK9-3249, MYK9-3591). The list itself (what is
 * left, its order and its links) is `buildFinishList`'s; this file only says which group a line
 * sits in, which line is promoted as the next step, and the short words around them.
 */
export interface FinishLayout {
  /** The first open line that can be acted on now; none before the show or once closed. Shown once, promoted above both columns, never repeated below. */
  next: FinishListItem | undefined;
  /** The left column's work: open and unchecked lines, then finished ones. */
  work: { title: string; items: FinishListItem[] };
  /** Information worth a look, never work left. */
  advice: FinishListItem[];
  /** The registry submission and Close the show. */
  wrapUp: FinishListItem[];
  /** Lines still open, the close step aside, and lines this screen could not check. */
  openCount: number;
  unknownCount: number;
}

/** What can already be waiting before the first dog is scored. */
const WAITING_BEFORE = new Set([
  'pending-review',
  'payment-due',
  // MYK9-2480: cash and checks taken on this device before scoring starts.
  'desk-payments',
  'refund-review',
  'flagged-pulls',
  'incidents',
]);

/** Lines that mean the results file is not complete yet. */
const RESULTS_GAPS = new Set(['unknown-counts', 'unscored', 'unfinished', 'unreleased']);

export function layoutFinishList(
  items: readonly FinishListItem[],
  {
    judgeDaysShown,
    stage,
    stale = false,
  }: {
    judgeDaysShown: boolean;
    stage: FinishStage;
    /** Offline, or a read failed or is not confirmed: what is on screen may be out of date. */
    stale?: boolean;
  }
): FinishLayout {
  const { closed, unpublished, statusUnknown, before, judgingAhead } = stage;
  // The results are sent only once everything they hold is in, so the send is not promoted while
  // any class is still to be scored, checked or posted.
  const incomplete = items.some(
    item => RESULTS_GAPS.has(item.key) && (item.state === 'open' || item.state === 'unknown')
  );
  // One rule: with anything stale or unread, no step is recommended at all.
  const notChecked = (item: FinishListItem) => item.state === 'unknown' || item.partlyUnknown;
  const unsure = stale || statusUnknown || items.some(notChecked);
  // Until the last show day, dogs without a result are expected: listed, never promoted, and
  // neither is closing over them.
  const next =
    closed || before || unsure
      ? undefined
      : items.find(
          item =>
            item.state === 'open' &&
            !item.notYet &&
            !(incomplete && item.isSubmission) &&
            !(unpublished && item.key === 'close') &&
            // Closing is only the next step once nothing else is open, held back or not.
            !(item.key === 'close' && items.some(line => line !== item && line.state === 'open')) &&
            !(judgingAhead && item.key === 'unscored')
        );
  // The judge-day column answers an open initials step itself, so that line is not listed again.
  // Once every initial is in, the quiet "collected" tick stays in the list.
  const inColumn = (item: FinishListItem) =>
    Boolean(item.isJudgeSignOff) && judgeDaysShown && item.state !== 'done';
  const isWrap = (item: FinishListItem) => Boolean(item.isSubmission) || item.key === 'close';
  const listed = items.filter(item => item !== next && !inColumn(item));
  const waiting = (item: FinishListItem) => item.state === 'open' || item.state === 'unknown';
  const work = closed
    ? {
        title: 'Still open',
        items: listed.filter(item => waiting(item) && item.key !== 'close'),
      }
    : before
      ? {
          title: 'Already waiting for you',
          items: listed.filter(item => waiting(item) && WAITING_BEFORE.has(item.key)),
        }
      : {
          title: 'Before you close',
          items: [
            ...listed.filter(item => !isWrap(item) && waiting(item)),
            ...listed.filter(item => !isWrap(item) && item.state === 'done'),
          ],
        };
  return {
    next,
    work,
    advice: closed || before ? [] : listed.filter(item => !isWrap(item) && item.state === 'info'),
    wrapUp: closed ? [] : listed.filter(isWrap),
    openCount: items.filter(item => item.state === 'open' && item.key !== 'close').length,
    unknownCount: items.filter(notChecked).length,
  };
}

export const itemCount = (count: number) => `${count} ${count === 1 ? 'item' : 'items'}`;

/** What is left, keeping "open" apart from "could not be checked"; null when neither. */
export function leftText(openCount: number, unknownCount: number): string | null {
  const open = openCount > 0 ? `${itemCount(openCount)} still open` : null;
  const unchecked =
    unknownCount > 0 ? `${open ? unknownCount : itemCount(unknownCount)} not checked` : null;
  return [open, unchecked].filter(Boolean).join(', ') || null;
}

/** The line under the "Finish the show" heading. */
export function finishSubline(layout: FinishLayout, stage: FinishStage): string {
  const { openCount, unknownCount } = layout;
  const notChecked = unknownCount > 0 ? `${unknownCount} not checked` : null;
  if (stage.closed) {
    return ['Closed', openCount > 0 ? `${itemCount(openCount)} still open` : null, notChecked]
      .filter(Boolean)
      .join(' · ');
  }
  if (stage.before) {
    return stage.startsOn ? `The show starts ${stage.startsOn}` : 'No dogs scored yet';
  }
  const left = openCount > 0 ? `${itemCount(openCount)} left before closing` : null;
  const idle = stage.unpublished ? 'Publish the show before closing' : 'Nothing left on this list';
  return [left, notChecked].filter(Boolean).join(' · ') || idle;
}

/** A submission still to be made, not a resend. */
const isFirstSend = (item: FinishListItem) => item.label.startsWith('Send results');

/**
 * The words under the submission and Close rows: whether the results are complete and when they
 * are due, and that the show can be closed over open items.
 */
export function wrapUpNote(
  item: FinishListItem,
  items: readonly FinishListItem[],
  layout: FinishLayout,
  stage: FinishStage
): string | undefined {
  if (item.key === 'close') {
    if (stage.unpublished) return 'A show can be closed once it is published.';
    // An unread status cannot say the show can be closed.
    if (stage.statusUnknown) return undefined;
    if (stage.before) return 'Available any time';
    const left = leftText(layout.openCount, layout.unknownCount);
    return left ? `${left}. You can still close.` : undefined;
  }
  if (item.state !== 'open' || !isFirstSend(item) || stage.before) {
    return item.note;
  }
  const find = (key: string) => items.find(line => line.key === key);
  const gap =
    find('unscored')?.label ??
    find('unfinished')?.label ??
    (find('unreleased')?.state === 'open' ? 'some classes are not posted' : null);
  if (gap) return `Results not complete: ${gap}.`;
  return item.note;
}

/** The verb on the promoted button. */
export function finishActionLabel(item: FinishListItem): string {
  if (item.key === 'close') return 'Close the show';
  if (item.isJudgeSignOff) {
    return /signature/i.test(item.label) ? 'Collect signatures' : 'Record initials';
  }
  if (item.isSubmission) return isFirstSend(item) ? 'Submit results' : 'Send again';
  switch (item.key) {
    case 'pending-review':
      return 'Review entries';
    case 'payment-due':
      return 'Review balances';
    case 'desk-payments':
      return 'See saved payments';
    case 'refund-review':
      return 'Review refunds';
    case 'flagged-pulls':
      return 'Open check-in desk';
    case 'unreleased':
      return 'Post results';
    case 'to-print':
      return 'Print results';
    case 'unscored':
    case 'unfinished':
      return 'View classes';
    case 'incidents':
      return 'Open incident log';
    default:
      return 'Open';
  }
}

/** The short verb beside a row of the list. */
export function finishRowVerb(item: FinishListItem): string {
  if (item.key === 'close') return 'Close';
  if (item.isJudgeSignOff) return 'Record';
  switch (item.key) {
    case 'pending-review':
    case 'payment-due':
      return 'Review';
    case 'desk-payments':
      return 'See';
    case 'refund-review':
      return 'Decide';
    case 'flagged-pulls':
      return 'Check-in desk';
    case 'unreleased':
      return 'Post';
    case 'to-print':
      return 'Print';
    case 'unscored':
    case 'unfinished':
    case 'unknown-counts':
      return 'View';
    default:
      return 'Open';
  }
}
