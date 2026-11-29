// What a failed waitlist expiry run says on its operator alerts, in plain words
// (MYK9-2607). The raw error text stays in the cron logs and the Sentry check-in;
// the alert board prints every detail key, so a raw `errors: [...]` array there
// reads as noise to a site admin.
//
// Two facts, two alerts: the RUN failed (job health, closes when a later run
// succeeds) and an ENTRY's exhibitor may not have been told (lasts until a person
// deals with it, never self-closes).

const TIMEOUT = /statement timeout|timed out|timeout/i;

// The first error's prefix names the step that failed. Prefixes are the ones
// index.ts, cronOutcome.ts and offerStep.ts write.
const STEPS: Array<[RegExp, string]> = [
  [/^Fetch expired:/, 'looking for expired offers'],
  [/^Expire /, 'expiring an offer'],
  [/^Mail-in notice /, 'notifying a secretary about a mail-in entry'],
  [/^(Offer step:|Offer )/, 'offering open spots'],
];

function stepOf(error: string): string | null {
  for (const [pattern, step] of STEPS) if (pattern.test(error)) return step;
  return null;
}

// Errors the next run will NOT retry. An expiry notice that could not be queued
// belongs to an offer already expired (the next run no longer lists it) and the
// notification retry only sees queued events. "Process" is a throw from the same
// loop, possibly after the offer expired. Every other error leaves its work to be
// found again next run: expiry leaves the row 'offered', the offer step and the
// mail-in notice re-list the same candidate, and offers are one transaction each.
const UNRETRIED = /^(Expiry notice|Process) (\S+?):/;

export const MISSED_NOTICE_TITLE = 'Waitlist expiry notice not sent';
export const MISSED_NOTICE_KEY_PREFIX = 'waitlist-notice-missed:';

export interface MissedNotice {
  entryId: string;
  /** true: the notice failed to queue. false: the loop threw and it may not have been sent. */
  confirmed: boolean;
}

/** One entry per affected waitlist entry, in first-seen order; a confirmed failure wins. */
export function missedNotices(errors: string[]): MissedNotice[] {
  const byEntry = new Map<string, MissedNotice>();
  for (const error of errors) {
    const m = UNRETRIED.exec(error);
    if (!m) continue;
    const confirmed = m[1] === 'Expiry notice';
    const seen = byEntry.get(m[2]);
    if (!seen) byEntry.set(m[2], { entryId: m[2], confirmed });
    else if (confirmed) seen.confirmed = true;
  }
  return [...byEntry.values()];
}

/** True for a legacy run alert whose raw `detail.errors` holds an unsent-notice error. */
export function legacyAlertHoldsMissedNotice(detail: Record<string, unknown> | null): boolean {
  const errors = detail?.errors;
  return Array.isArray(errors) && errors.some(e => typeof e === 'string' && UNRETRIED.test(e));
}

/** The per-entry alert sentence. */
export function missedNoticeSentence(notice: MissedNotice): string {
  return notice.confirmed
    ? `The expiry notice for waitlist entry ${notice.entryId} was not sent. Tell the exhibitor yourself, then resolve this alert.`
    : `The expiry notice for waitlist entry ${notice.entryId} may not have been sent. Check with the exhibitor, then resolve this alert.`;
}

/** One or two sentences a site admin can read: which step failed, and why when it timed out. */
export function plainWaitlistFailure(errors: string[]): string {
  const rest = errors.filter(e => !UNRETRIED.test(e));
  const first = rest[0] ?? '';
  const step = stepOf(first);
  let sentence = 'The waitlist expiry job failed.';
  if (step) {
    sentence = TIMEOUT.test(first)
      ? `The waitlist expiry job timed out while ${step}.`
      : `The waitlist expiry job failed while ${step}.`;
  }
  const more = rest.length - 1;
  if (more > 0) sentence += ` ${more} other problem${more === 1 ? '' : 's'} in the same run.`;
  const notices = missedNotices(errors).length;
  if (notices === 1) sentence += ' 1 exhibitor notice needs follow-up; see the separate alert.';
  if (notices > 1) {
    sentence += ` ${notices} exhibitor notices need follow-up; see the separate alerts.`;
  }
  return sentence;
}
