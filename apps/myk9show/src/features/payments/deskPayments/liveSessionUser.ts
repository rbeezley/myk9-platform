import { createSessionBoundSupabaseClient, supabase } from '@/services/database/supabaseClient';
import { readPersistedAuthUserId } from '@/services/database/persistedAuthUserId';

/** The signed-in session at one moment: whose it is, and a client that sends only as it. */
export interface BoundSession {
  userId: string;
  /** A client fixed to this session's token: an account switch in another tab cannot change it. */
  client: ReturnType<typeof createSessionBoundSupabaseClient>;
}

/**
 * MYK9-2479: the session a desk payment is sent as, read from the auth client at the moment
 * of sending, with a client bound to that session's token. Every desk payment write goes
 * through it, so the account checked is the account that sends (Codex round 3 on #5207): the
 * shared client resolves its own token per request, and on a shared laptop another tab can
 * switch accounts in between. Null when no session is held or it cannot be read.
 */
export async function readBoundSession(): Promise<BoundSession | null> {
  try {
    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session) return null;
    return {
      userId: session.user.id,
      client: createSessionBoundSupabaseClient(session.access_token),
    };
  } catch {
    return null;
  }
}

/**
 * The account this device is signed in as, read from the stored session without any request:
 * what a payment saved offline is stamped with. Null when none is stored.
 */
export function readStoredSessionUserId(): string | null {
  return readPersistedAuthUserId();
}
