import type { User } from 'npm:@supabase/supabase-js@2.49.1';

import { assertClubApproved } from '../_shared/clubApproval.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { assertShowStaff, type CallerRpcClient } from '../_shared/showStaffAuthz.ts';

export interface ResultsShowScope {
  id: string;
  club_id: string | null;
  secretary_email: string | null;
  /** The show's club; `is_demo` marks a test club that must never reach a registry. */
  clubs: { is_demo: boolean | null; authorized_at: string | null } | null;
}

export interface SendResultsAuthorization {
  show: ResultsShowScope;
  /** The authenticated caller's own email (people.email), resolved server-side. */
  callerEmail: string | null;
}

interface SupabaseQueryResult<T = unknown> {
  data: T | null;
  error: unknown;
}

interface SupabaseQuery<T = unknown> extends PromiseLike<SupabaseQueryResult<T>> {
  select(columns: string): SupabaseQuery<T>;
  eq(column: string, value: unknown): SupabaseQuery<T>;
  maybeSingle(): Promise<SupabaseQueryResult<T>>;
}

export interface SendResultsSupabaseClient {
  from(table: string): SupabaseQuery;
}

/**
 * Pure address derivation: cc + reply-to are a function of the show record's
 * secretary_email, falling back to the authenticated caller's own email — never
 * of the request body. Many app-created shows have a null `secretary_email`, so
 * the caller-email fallback preserves the pre-existing behavior of replying to
 * the submitting official without trusting a caller-supplied address. Returns
 * null only when neither is available (caller then omits cc/reply-to).
 */
export function deriveResultsAddresses(
  show: { secretary_email: string | null },
  callerEmail: string | null
): { secretaryEmail: string | null } {
  const secretary = show.secretary_email?.trim();
  if (secretary) return { secretaryEmail: secretary };
  const caller = callerEmail?.trim();
  return { secretaryEmail: caller ? caller : null };
}

/**
 * Fail-closed authorization for send-results. Resolves the results' show, then
 * asks the server's show rule (`can_manage_show`, MYK9-2633) whether the caller
 * is staff on it, throwing before the caller can invoke Resend. Returns the resolved show plus the
 * caller's own email so the handler can derive server-side addresses.
 */
export async function assertSendResultsAuthorization(args: {
  supabase: SendResultsSupabaseClient;
  /** Carries the caller's JWT; the predicate reads auth.uid(). */
  callerClient: CallerRpcClient;
  user: User | { id: string } | undefined;
  showId: string;
}): Promise<SendResultsAuthorization> {
  if (!args.user) {
    throw new HttpError(401, 'Unauthorized');
  }

  const { data: show, error: showError } = (await args.supabase
    .from('shows')
    .select('id, club_id, secretary_email, clubs(is_demo, authorized_at)')
    .eq('id', args.showId)
    .maybeSingle()) as SupabaseQueryResult<ResultsShowScope>;

  if (showError) {
    throw new HttpError(500, 'Failed to verify results authorization');
  }
  if (!show) {
    throw new HttpError(404, 'Show not found');
  }

  await assertShowStaff(args.callerClient, show.id, {
    forbidden: 'Forbidden: secretary or admin role required',
    checkFailed: 'Failed to verify results authorization',
  });
  assertClubApproved(show.clubs);

  const { data: caller } = (await args.supabase
    .from('people')
    .select('email')
    .eq('auth_user_id', args.user.id)
    .maybeSingle()) as SupabaseQueryResult<{ email: string | null }>;

  return { show, callerEmail: caller?.email ?? null };
}
