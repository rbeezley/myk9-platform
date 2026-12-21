import { supabase } from '@/services/database/supabaseClient';
import { resolveGetSessionUser } from '@/hooks/authSessionUser';

/**
 * MYK9-3339: who the saved people directory was read for, and when. The directory is scoped by
 * RLS to the account that read it, so another account's copy is never current.
 */
export interface DirectoryStamp {
  viewerId: string;
  loadedAt: number;
}

/** How long a whole directory read is reused at app start before it is downloaded again. */
export const DIRECTORY_FRESH_MS = 10 * 60 * 1000;

/** The auth user a directory read is made as, from the local session (no network). */
export async function readDirectoryViewerId(): Promise<string | null> {
  try {
    const {
      data: { session },
      error,
    } = await supabase.auth.getSession();
    return resolveGetSessionUser(session, error)?.id ?? null;
  } catch {
    // No answer: the read is not stamped, so the next start downloads again.
    return null;
  }
}

/** Null unless one account was signed in for the whole of a complete read. */
export function directoryStampFor(
  before: string | null,
  after: string | null,
  short: boolean
): DirectoryStamp | null {
  if (short || !before || before !== after) return null;
  return { viewerId: before, loadedAt: Date.now() };
}

export function isDirectoryCurrent(directory: {
  stamp: DirectoryStamp | null;
  viewerId: string;
  count: number;
  incomplete: boolean;
  /** Contact details were removed at a sign-out, so only a download restores them. */
  contactsStripped: boolean;
}): boolean {
  const { stamp, viewerId, count, incomplete, contactsStripped } = directory;
  if (!stamp || stamp.viewerId !== viewerId || count === 0) return false;
  if (incomplete || contactsStripped) return false;
  const age = Date.now() - stamp.loadedAt;
  // A negative age means the device clock moved back: the age is unknown.
  return age >= 0 && age < DIRECTORY_FRESH_MS;
}
