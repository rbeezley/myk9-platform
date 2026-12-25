import { supabase } from '@/services/database/supabaseClient';
import { PEOPLE_MAPPER_COLUMNS } from '@/services/database/users/peopleColumns';
import { JUDGE_QUALIFICATIONS_SELECT } from '@/services/database/users/allPeoplePaged';

/**
 * MYK9-3550: the saved people directory is reused only when the server says this
 * account may read it AND that its content has not changed. `people_directory_stamp()`
 * answers both in one call: it hashes the directory under the caller's RLS and is null
 * for an account that may not read it. Roles cached on the device are never consulted.
 */

/** A deploy that changes the columns read must not reuse a copy that lacks them. */
const COPY_SHAPE = `${PEOPLE_MAPPER_COLUMNS}|${JUDGE_QUALIFICATIONS_SELECT}`;

/**
 * `denied` is the server saying this account may not read the directory, so the saved
 * copy has to go. A null `stamp` otherwise means it could not say (offline, or no such
 * function), which keeps the copy and downloads as before.
 */
export interface DirectoryAnswer {
  denied: boolean;
  /** What a copy downloaded now should be saved with. */
  stamp: string | null;
}

/** Read BEFORE the download: a change in between only costs one more download next time. */
export async function readDirectoryStamp(accountId: string): Promise<DirectoryAnswer> {
  try {
    const { data, error } = await supabase.rpc('people_directory_stamp');
    if (error) return { denied: false, stamp: null };
    if (data === null) return { denied: true, stamp: null };
    return { denied: false, stamp: `${accountId}|${data}|${COPY_SHAPE}` };
  } catch {
    return { denied: false, stamp: null };
  }
}

/** A blocked database must not hold up the directory. */
const HYDRATION_WAIT_MS = 3000;

let hydrating: Promise<void> | null = null;

/**
 * Waits for the saved copy before the load compares it. All loads share one read,
 * because a second `rehydrate` supersedes the first, whose promise then resolves early.
 * The wait is bounded; a copy that arrives after the server has answered is ignored by
 * the store's merge (`fromServer`). Call it before the store is written.
 */
export function ensureHydrated(api: {
  hasHydrated: () => boolean;
  rehydrate: () => Promise<void> | void;
}): Promise<void> {
  if (api.hasHydrated()) return Promise.resolve();
  hydrating ??= Promise.resolve(api.rehydrate()).finally(() => {
    hydrating = null;
  });
  const read = hydrating;
  return new Promise(resolve => {
    const timer = setTimeout(resolve, HYDRATION_WAIT_MS);
    void read.finally(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}
