import type { FinishListItem } from '@/features/show-closeout/finishList';

/**
 * How the Finish tab lays out the Finish list (MYK9-3249). The list itself (what is left, its
 * order and its links) is `buildFinishList`'s; this file only says which group a line sits in,
 * which line is promoted as the next step, and the short words on each line's action.
 */
export interface FinishLayout {
  /** The first open line: shown once, promoted above both columns, never repeated below. */
  next: FinishListItem | undefined;
  /** Entries, money, posting and printing: everything to look over before closing. */
  review: FinishListItem[];
  /** The registry submission and Close the show. */
  wrapUp: FinishListItem[];
}

export function layoutFinishList(
  items: readonly FinishListItem[],
  options: { judgeDaysShown: boolean }
): FinishLayout {
  const next = items.find(item => item.state === 'open');
  const review: FinishListItem[] = [];
  const wrapUp: FinishListItem[] = [];
  for (const item of items) {
    if (item === next) continue;
    // The judge-day column answers an open initials step itself, so that line is not listed
    // again. Once every initial is in, the quiet "collected" tick stays in the list.
    if (item.isJudgeSignOff && options.judgeDaysShown && item.state !== 'done') continue;
    if (item.isSubmission || item.key === 'close') wrapUp.push(item);
    else review.push(item);
  }
  // Advice (the shared-handler note) and routine print information read after the work.
  const isAdvice = (item: FinishListItem) => item.state === 'info';
  return {
    next,
    review: [...review.filter(i => !isAdvice(i)), ...review.filter(isAdvice)],
    wrapUp,
  };
}

/** The verb on a line's action: the promoted button and the compact link beside each line. */
export function finishActionLabel(item: FinishListItem): string {
  if (item.key === 'close') return 'Close the show';
  if (item.isJudgeSignOff) {
    return /signature/i.test(item.label) ? 'Collect signatures' : 'Record initials';
  }
  if (item.isSubmission) return /^submit/i.test(item.label) ? 'Submit results' : 'Send again';
  switch (item.key) {
    case 'pending-review':
      return 'Review entries';
    case 'payment-due':
      return 'Review balances';
    case 'refund-review':
      return 'Review refunds';
    case 'flagged-pulls':
      return 'Open check-in desk';
    case 'unreleased':
      return 'Post results';
    case 'to-print':
      return 'Print results';
    case 'handler-clash':
      return 'View dogs';
    default:
      return 'Open';
  }
}
