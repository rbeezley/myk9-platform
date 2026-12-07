// Site-wide `platform_settings.premium_included` switch read (MYK9-2598).
//
// Online-only, like the entitlement context beside it: the switch is an
// operator setting, not domain data, so it does not go through
// @myk9/replication. The server decides every write; the app reads the switch
// only to decide what to show.

import { supabase } from '../supabaseClient';

/**
 * Reads the switch, signed in or signed out. `anon` holds a COLUMN-level grant
 * on `premium_included` only, so the select names that one column and filters
 * on nothing (a filter on `id` would need SELECT on `id` and 403). The table is
 * a singleton, so `.limit(1)` is the row.
 *
 * A missing row or a non-boolean value reads as off, the same as the server's
 * helpers. A failed request throws, and the caller treats it as "no fresh read".
 */
export async function fetchPremiumIncluded(): Promise<boolean> {
  const { data, error } = await supabase
    .from('platform_settings')
    .select('premium_included')
    .limit(1)
    .maybeSingle();

  if (error) {
    throw new Error(`fetchPremiumIncluded: ${error.message}`);
  }

  return data?.premium_included === true;
}
