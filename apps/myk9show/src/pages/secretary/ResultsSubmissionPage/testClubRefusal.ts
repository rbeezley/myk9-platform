export const TEST_CLUB_NOT_SENT_MESSAGE =
  'This is a practice club, so results are not sent to AKC. Download the file to see what would be sent.';

/** True when a failed send-results call was the server's practice-club refusal. */
export async function isTestClubRefusal(error: unknown): Promise<boolean> {
  const context = (error as { context?: { json?: () => Promise<unknown> } } | null)?.context;
  if (!context?.json) return false;
  try {
    const body = (await context.json()) as { code?: string } | null;
    return body?.code === 'test_club_not_sent';
  } catch {
    return false;
  }
}
