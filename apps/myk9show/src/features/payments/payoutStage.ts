/**
 * The sentence a club reads for one show's payout (MYK9-1985).
 *
 * Every show row answers "when do we get paid?" with a date or a deadline, never
 * a status word alone. The dates come from payoutDeadline.ts, the one copy of
 * the five-business-day promise (MYK9-1956).
 *
 * Failures split by whose they are to fix, the same split the payout run makes
 * (supabase/functions/_shared/payoutFailureOwner.ts): a failure stamped
 * `club_account:` is the club's bank account; anything else is the platform's.
 * The payout run picks a show whose last attempt failed up again every night
 * (cron-process-payouts/eligibleShows.ts), so a platform failure needs nothing
 * from the club, and a club failure keeps failing until the account is fixed.
 *
 * Past the promised date, an unsent payout reads as delayed (MYK9-1956 owner
 * decision): a past date is never shown as the expected date.
 *
 * Every money input is the server's (club_show_payout_figures, MYK9-2454, owner
 * decision A): `paid` says whether money moved, `owedCents` whether anything is
 * still owed, recomputed the way the payout run computes it, and `payout` is the
 * canonical row. Nothing here reads a stored amount or a client-side net, which
 * lag a refund until the nightly run.
 *
 * Precedence: a sent payout reads Sent; then nothing owed with no money moving
 * (fully refunded, or no online fees); then a club-account failure; then
 * everything else. No other branch looks at a zero.
 */
import { getTrialTimezone } from '@/features/registries';
import { calendarDateInTimeZone } from '@/utils/calendarDate';
import type { ClubShowPayoutFigures } from './clubShowPayoutFigures';
import type { PayoutsAccountState } from './payoutBadge';
import { payoutTimeline, showCalendarDay, type PayoutTimeline } from './payoutDeadline';

/**
 * Mirror of CLUB_FAILURE_REASON_PREFIX in
 * supabase/functions/_shared/payoutFailureOwner.ts, which the edge function
 * cannot share with the app. payoutStage.test.ts pins the two equal.
 */
export const CLUB_FAILURE_REASON_PREFIX = 'club_account';

export type PayoutStageKind =
  | 'before-due'
  | 'checking'
  | 'sending'
  | 'sent'
  | 'delayed'
  | 'failed-platform'
  | 'failed-club'
  | 'bank-not-connected'
  | 'nothing-to-send'
  | 'unknown';

export interface PayoutStage {
  kind: PayoutStageKind;
  text: string;
  /** A sent payout's instant and the day as the sentence prints it, for a machine-readable <time>. */
  sentOn?: { dateTime: string; label: string };
}

/** The server's figures for one show, as useClubShowPayoutFigures returns them. */
export type PayoutStageFigures = Pick<
  ClubShowPayoutFigures,
  'owedCents' | 'payout' | 'paid' | 'fullyRefunded' | 'showEndDate'
>;

/**
 * Who reads the line (MYK9-2542): the club's own admin, or a site admin looking at a club they
 * do not administer, who is never addressed as the club. Defaults to the club.
 */
export type PayoutViewer = 'club' | 'observer';

export interface PayoutStageInput {
  figures: PayoutStageFigures;
  accountState: PayoutsAccountState;
  viewer?: PayoutViewer;
  /**
   * The show's last day and timezone from the replicated shows read, or null when that read
   * does not have the show (not yet synced, or soft-deleted, which the figures RPC keeps).
   * When present it supplies the last day and the timezone; when null, the last day falls
   * back to the server's `figures.showEndDate`.
   */
  schedule: { lastDay: string; timeZone: string } | null;
  now: Date;
}

const UNKNOWN_SHOW_DEADLINE = "Paid within five business days of the show's last day.";
const DELAYED = "Your payout is taking longer than usual. We'll be in touch by email.";
const PLATFORM_FAILURE = "We couldn't send this. We're on it, and you don't need to do anything.";

/** The sentences that speak to the club, in the words each viewer reads. */
const VIEWER_COPY: Record<
  PayoutViewer,
  {
    delayed: string;
    platformFailure: string;
    inAccount: string;
    bankAttention: string;
    bankWaiting: string;
  }
> = {
  club: {
    delayed: DELAYED,
    platformFailure: PLATFORM_FAILURE,
    inAccount: 'Usually in your account the next business day.',
    bankAttention: 'Your bank account needs attention. See Bank account above.',
    bankWaiting: "Waiting for your club's bank account. See Bank account above.",
  },
  observer: {
    delayed: 'This payout is taking longer than usual.',
    platformFailure: 'This payout could not be sent. The club does not need to do anything.',
    inAccount: "Usually in the club's account the next business day.",
    bankAttention: "The club's bank account needs attention. See Bank account above.",
    bankWaiting: "Waiting for the club's bank account. See Bank account above.",
  },
};

function isClubFailure(reason: string | null): boolean {
  return !!reason && reason.startsWith(`${CLUB_FAILURE_REASON_PREFIX}:`);
}

/** "December 9", with the year only when it is not this year on the show's calendar. */
function formatDay(isoDate: string, today: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  const sameYear = isoDate.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'long',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(date);
}

/** "Paid by December 16." on a known schedule, the promise in words otherwise. */
function deadline(timeline: PayoutTimeline | null): string {
  return timeline
    ? `Paid by ${formatDay(timeline.dueDate, timeline.today)}.`
    : UNKNOWN_SHOW_DEADLINE;
}

function stageOf(kind: PayoutStageKind, text: string): PayoutStage {
  return { kind, text };
}

export function resolvePayoutStage({
  figures,
  accountState,
  viewer = 'club',
  schedule,
  now,
}: PayoutStageInput): PayoutStage {
  const copy = VIEWER_COPY[viewer];
  const timeZone = schedule?.timeZone ?? getTrialTimezone(undefined);
  // The replicated schedule first: a reschedule updates it at once, while the cached figures
  // keep the old date until they refetch. The server's end date only when the schedule has no
  // such show (soft-deleted), where dropping it promised "within five business days" to a show
  // months past due (owner, 2026-11-26).
  const lastDay = schedule?.lastDay ?? showCalendarDay(figures.showEndDate) ?? null;
  const timeline = payoutTimeline(lastDay, timeZone, now);
  const { payout, paid } = figures;
  const status = payout?.status ?? null;

  // 1. Money moved, whatever happened after (a later refund is the club's to settle).
  // `sent` exists only for a completed payout above $0 (clubShowPayoutFigures.ts).
  if (paid.kind === 'sent') {
    const completedAt = payout?.completedAt ?? null;
    const sentDay = completedAt ? calendarDateInTimeZone(new Date(completedAt), timeZone) : null;
    const today = calendarDateInTimeZone(now, timeZone);
    const label = sentDay ? formatDay(sentDay, today) : null;
    const sent = label ? `Sent ${label}.` : 'Sent.';
    return {
      kind: 'sent',
      text: `${sent} ${copy.inAccount}`,
      ...(completedAt && label ? { sentOn: { dateTime: completedAt, label } } : {}),
    };
  }

  // 2-3. Nothing owed and no money moving. The payout run never sends $0: it
  // skips such a show, or closes its parked row at $0, and makes no replacement
  // for a failed one. So no deadline, bank request, delay or fix applies to it,
  // whatever the payout row's status or stored amount. A transfer already in
  // flight is a fact and falls through to "Being sent".
  if (paid.kind === 'none' && figures.owedCents <= 0) {
    return figures.fullyRefunded
      ? stageOf('nothing-to-send', 'Nothing to send. Every entry fee for this show was refunded.')
      : stageOf(
          'nothing-to-send',
          'Nothing to send. This show has no online entry fees to pay out.'
        );
  }

  // 4. The club's to fix. The row names no control of its own: the Bank account card above
  // owns every bank action (owner decision A, 2026-11-26).
  if (status === 'failed' && isClubFailure(payout?.failureReason ?? null)) {
    return stageOf('failed-club', copy.bankAttention);
  }

  // 5. Everything else.
  if ((status === null || status === 'pending') && accountState === 'not-enabled') {
    return stageOf('bank-not-connected', copy.bankWaiting);
  }

  const known = [null, 'pending', 'awaiting_approval', 'approved', 'held', 'processing', 'failed'];
  if (!known.includes(status)) {
    // INTENT: never render a raw database enum to a club.
    return stageOf('unknown', "We can't show where this payout is right now.");
  }

  if (timeline?.pastDue) return stageOf('delayed', copy.delayed);

  switch (status) {
    case 'awaiting_approval':
    case 'approved':
    case 'held':
      // A held payout is still only waiting: the club never sees the hold or its reason.
      return stageOf('checking', `Being checked by myK9Show. ${deadline(timeline)}`);
    case 'processing':
      return stageOf('sending', `Being sent now. ${deadline(timeline)}`);
    case 'failed':
      return stageOf(
        'failed-platform',
        timeline ? `${copy.platformFailure} ${deadline(timeline)}` : copy.platformFailure
      );
    default:
      if (!timeline) return stageOf('before-due', UNKNOWN_SHOW_DEADLINE);
      return stageOf(
        'before-due',
        timeline.showEnded
          ? deadline(timeline)
          : `Paid within five business days of ${formatDay(timeline.lastDay, timeline.today)}.`
      );
  }
}
