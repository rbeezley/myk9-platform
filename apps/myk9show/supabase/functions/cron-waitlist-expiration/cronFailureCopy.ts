// What a failed waitlist expiry run says on the operator alert, in plain words
// (MYK9-2607). The raw error text stays in the cron logs and the Sentry check-in;
// the alert board prints every detail key, so a raw `errors: [...]` array there
// reads as noise to a site admin.

const TIMEOUT = /statement timeout|timed out|timeout/i;

// The first error's prefix names the step that failed. Prefixes are the ones
// index.ts, cronOutcome.ts and offerStep.ts write.
const STEPS: Array<[RegExp, string]> = [
  [/^Fetch expired:/, 'looking for expired offers'],
  [/^(Expire|Process) /, 'expiring an offer'],
  [/^Expiry notice /, 'queueing an expiry notice'],
  [/^Mail-in notice /, 'notifying a secretary about a mail-in entry'],
  [/^(Offer step:|Offer )/, 'offering open spots'],
];

function stepOf(error: string): string | null {
  for (const [pattern, step] of STEPS) if (pattern.test(error)) return step;
  return null;
}

/** One or two sentences a site admin can read: which step failed, and why when it timed out. */
export function plainWaitlistFailure(errors: string[]): string {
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
