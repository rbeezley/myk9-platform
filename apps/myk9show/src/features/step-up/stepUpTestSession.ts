/**
 * Test-only: make the shared client report a signed-in session holding `token`, so a
 * step-up-gated action (ensureRecentReauth) sees an account. Restore with vi.restoreAllMocks.
 */
import { vi } from 'vitest';
import { supabase } from '@/services/database/supabaseClient';
import { testJwt } from './stepUpTestTokens';

/** A token for account `u1` that confirmed its password a second ago. */
export const FRESH_TEST_TOKEN = testJwt('u1', 1, 'fresh');

export function holdStepUpSession(token: string = FRESH_TEST_TOKEN): void {
  vi.spyOn(supabase.auth, 'getSession').mockResolvedValue({
    data: { session: { access_token: token } },
    error: null,
  } as unknown as Awaited<ReturnType<typeof supabase.auth.getSession>>);
}

/** The headers a gated call carries when sent with `token`. */
export function bearerHeaders(token: string = FRESH_TEST_TOKEN) {
  return { headers: { Authorization: `Bearer ${token}` } };
}
