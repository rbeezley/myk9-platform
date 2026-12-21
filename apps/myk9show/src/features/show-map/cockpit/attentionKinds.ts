import type { ShowDeskPendingSignal, ShowDeskPendingSignalId } from '../showDeskPendingSignals';
import type { ShowMapActionId } from '../showMapActions';
import type { CockpitAttentionKind, SecretaryCockpitAttention } from './secretaryCockpitTypes';

/**
 * What every Needs attention item is, in one place (MYK9-2968). The folded strip names blockers
 * only, so an item's kind decides whether a secretary can miss it. Both tables are exhaustive:
 * a new action or signal does not compile until someone decides what it is.
 *
 * Red blocks the show (a class change before its trial, a class that cannot start), amber is work
 * under way, and waiting entries, payments, check-ins, a judge's initials (owner, 2026-12-19: show
 * day work, never a blocker), results and admin are grey.
 */
export const ACTION_ATTENTION_KIND: Readonly<Record<ShowMapActionId, CockpitAttentionKind>> = {
  'review-entry': 'blocker',
  'edit-score': 'active-work',
  'score-class': 'active-work',
  'print-check-in-sheet': 'blocker',
  'mark-class-started': 'blocker',
  'mark-class-complete': 'blocker',
  'open-schedule': 'blocker',
  'print-trial-reports': 'blocker',
  'mark-checked-in': 'blocker',
  'move-up-entry': 'blocker',
  'message-handler': 'blocker',
  // The judge's day item stands in for the show-level "N classes need judge's initials" signal
  // (secretaryCockpitModel), so the two share a kind.
  'collect-judge-signature': 'closeout',
  'review-results': 'closeout',
  'submit-final-results': 'closeout',
};

/** A signal's kind at high or highest priority; a medium signal is always administrative. */
const SIGNAL_ATTENTION_KIND: Readonly<Record<ShowDeskPendingSignalId, CockpitAttentionKind>> = {
  'entries-waiting-review': 'preparation',
  'entries-waiting-checkin': 'preparation',
  'entries-payment-due': 'preparation',
  'classes-needing-signature': 'closeout',
  'results-pending-closeout': 'blocker',
  'entries-held': 'blocker',
  'waitlist-waiting': 'blocker',
  'refunds-to-decide': 'blocker',
  'class-changes-waiting': 'blocker',
};

export function signalAttentionKind(signal: ShowDeskPendingSignal): CockpitAttentionKind {
  if (signal.priority === 'medium') return 'administrative';
  return SIGNAL_ATTENTION_KIND[signal.id];
}

/** What a folded Needs attention strip still names: blockers, so what stops the show is never hidden. */
export function namedWhenFolded(item: { kind: CockpitAttentionKind }): boolean {
  return item.kind === 'blocker';
}

/** Id prefix of "Prepare <sheet>" items, which the cockpit builds from the paperwork read. */
export const PREPARE_ATTENTION_ID_PREFIX = 'prepare:';

/**
 * Whether an item opens a folded Needs attention strip by itself (MYK9-3074): work other than a
 * blocker (entries to review, payments due). "Prepare <sheet>" items do not. While the print
 * records load, or when they cannot be read, the cockpit adds placeholder ones for every class
 * about to start, so counting them would open the strip for sheets that turn out to be printed.
 */
export function opensStripByDefault(item: { id: string; kind: CockpitAttentionKind }): boolean {
  return !namedWhenFolded(item) && !item.id.startsWith(PREPARE_ATTENTION_ID_PREFIX);
}

const ATTENTION_LIMIT = 3;

/**
 * What the open strip shows: every blocker (a folded strip names them all, so opening it never
 * shows fewer, MYK9-2968), then the next items up to the limit; the rest wait behind View more.
 */
export function openAttention(all: readonly SecretaryCockpitAttention[]) {
  let room = Math.max(0, ATTENTION_LIMIT - all.filter(namedWhenFolded).length);
  const items = all.filter(item => {
    if (namedWhenFolded(item)) return true;
    if (room === 0) return false;
    room -= 1;
    return true;
  });
  return { items, all, overflowCount: all.length - items.length };
}
