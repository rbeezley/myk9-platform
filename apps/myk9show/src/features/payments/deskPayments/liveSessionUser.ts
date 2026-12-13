import { supabase } from '@/services/database/supabaseClient';

/**
 * MYK9-2479: the account the NEXT request will be sent as, read from the auth client at the
 * moment of sending, not from React's copy of it: on a shared laptop another tab can switch
 * accounts, and the client then sends as the new account before this tab's context updates
 * (Codex round 1 on #5207). Null when no session is held or it cannot be read.
 */
export async function readLiveSessionUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.user.id ?? null;
  } catch {
    return null;
  }
}
