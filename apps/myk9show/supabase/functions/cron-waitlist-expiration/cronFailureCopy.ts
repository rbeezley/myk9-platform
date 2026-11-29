// What a failed waitlist expiry run says on the operator alert, in plain words
// (MYK9-2607). The raw error text stays in the cron logs and the Sentry check-in;
// the alert board prints every detail key, so a raw `errors: [...]` array there
// reads as noise to a site admin.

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

/** Entry ids of errors a good run would not repair; empty when every error retries itself. */
export function unretriedEntries(errors: string[]): string[] {
  return errors.flatMap(e => {
    const m = UNRETRIED.exec(e);
    return m ? [m[2]] : [];
  });
}

/** Key on the alert's detail that stops a good run from closing it. Prints as a sentence. */
export const FOLLOW_UP_KEY = 'follow_up';
export const FOLLOW_UP_TEXT = 'Resolve this alert yourself once the exhibitor has been told.';

/** One or two sentences a site admin can read: which step failed, and why when it timed out. */
export function plainWaitlistFailure(errors: string[]): string {
  const ids = unretriedEntries(errors);
  if (ids.length) {
    const sure = errors.some(e => e.startsWith('Expiry notice '));
    const shown = ids.slice(0, 3).join(', ');
    const extra = ids.length > 3 ? ` and ${ids.length - 3} more` : '';
    const rest = errors.filter(e => !UNRETRIED.test(e));
    return (
      `An exhibitor notice about an expired waitlist offer ${sure ? 'was not sent' : 'may not have been sent'} ` +
      `and needs a manual follow-up (waitlist entry ${shown}${extra}).` +
      (rest.length ? ` ${plainWaitlistFailure(rest)}` : '')
    );
  }
  const first = errors[0] ?? '';
  const step = stepOf(first);
  let sentence = 'The waitlist expiry job failed.';
  if (step) {
    sentence = TIMEOUT.test(first)
      ? `The waitlist expiry job timed out while ${step}.`
      : `The waitlist expiry job failed while ${step}.`;
  }
  const more = errors.length - 1;
  if (more > 0) sentence += ` ${more} other problem${more === 1 ? '' : 's'} in the same run.`;
  return sentence;
}
