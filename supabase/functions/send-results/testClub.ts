import { HttpError } from '../_shared/http/responses.ts';
import { requireEmailLogWrite } from '../_shared/emailLog.ts';

export const TEST_CLUB_NOT_SENT = 'test_club_not_sent';

export interface TestClubLogClient {
  from(table: string): { insert(row: Record<string, unknown>): PromiseLike<{ error: unknown }> };
}

/**
 * A test club's show never reaches a registry's real inbox (MYK9-2567). Runs
 * after authorization and before any Resend call: logs one failed email_log row
 * and throws a 409 the page maps to its practice-club sentence.
 */
export async function refuseTestClubSend(
  supabase: TestClubLogClient,
  show: { id: string; clubs?: { is_demo: boolean | null } | null }
): Promise<void> {
  if (show.clubs?.is_demo !== true) return;
  const { error } = await supabase.from('email_log').insert({
    recipient_email: null,
    email_type: 'registry_results_submission',
    status: 'failed',
    error_message: TEST_CLUB_NOT_SENT,
    show_id: show.id,
    status_updated_at: new Date().toISOString(),
  });
  requireEmailLogWrite(error, 'send-results');
  throw new HttpError(
    409,
    'This is a practice club, so results are not sent to the registry.',
    TEST_CLUB_NOT_SENT
  );
}
