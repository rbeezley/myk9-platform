/**
 * The "Results available" email text (MYK9-2076, MYK9-2426): one formatter for the
 * send-lifecycle-email drain, which sends it, and the app's lifecycle email preview
 * (apps/myk9show/src/features/lifecycle-emails/render.ts). Pure, with no imports, so both
 * trees load it. It links to the exhibitor's own show and lists nobody's results, so the
 * privacy rule in docs/INTENT.md (Exhibitor) holds.
 */

function clean(value: string | null | undefined): string {
  return (value ?? '').trim();
}

export function formatResultsAvailableEmail(args: {
  showName: string | null | undefined;
  recipientName: string | null | undefined;
  /** The exhibitor's My Shows link; left out of the body when there is none yet. */
  resultsUrl: string | null | undefined;
}): { subject: string; body: string } {
  const showName = clean(args.showName) || 'the show';
  // The first word, as every automatic lifecycle email greets.
  const firstName = clean(args.recipientName).split(/\s+/)[0] || 'there';
  const resultsUrl = clean(args.resultsUrl);
  const body = [
    `Hi ${firstName},`,
    `Results from ${showName} are ready.`,
    resultsUrl ? `View your results: ${resultsUrl}` : null,
    'Please contact the show secretary with questions.',
  ]
    .filter((line): line is string => line !== null)
    .join('\n\n');
  return { subject: `Results from ${showName} are ready`, body };
}
