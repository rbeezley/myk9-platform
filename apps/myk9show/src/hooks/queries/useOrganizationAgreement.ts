import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { queryKeys, cacheStrategies } from '@/lib/queryClient';
import type { Tables } from '@/types/supabase';
import {
  readSavedEntryAgreement,
  saveEntryAgreement,
} from '@/features/registration/savedEntryAgreement';

type OrganizationAgreement = Pick<
  Tables<'organization_agreements'>,
  'organization' | 'agreement_text'
>;

/** The read never reached the server: no PostgREST code, as a dropped connection or a timeout. */
function isTransportFailure(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code !== 'string' || code === '';
}

export const useOrganizationAgreement = (organization: string, enabled = true) => {
  return useQuery({
    queryKey: queryKeys.organizationAgreement(organization),
    // maybeSingle, not single. Only 'AKC' is seeded (migration 122), so for a
    // UKC or ASCA show `.single()` threw PGRST116 — "no rows" arrived as a
    // QUERY FAILURE, indistinguishable from the network being down. The entry
    // step then blocked forever behind a Retry that re-threw every time.
    // A missing row is now `null`: there is no agreement to present, which is a
    // configuration fact, not an error.
    queryFn: async (): Promise<OrganizationAgreement | null> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const saved = readSavedEntryAgreement(organization);
        if (saved !== undefined) return saved;
      }
      const { data, error } = await supabase
        .from('organization_agreements')
        .select('organization, agreement_text')
        .eq('organization', organization)
        .maybeSingle();

      if (error) {
        // MYK9-3137: with no signal, serve the copy an earlier online read left
        // on this device, so a late entry can be taken at the table. A server
        // answer that is an error (permissions, bad request) still fails.
        const saved = isTransportFailure(error) ? readSavedEntryAgreement(organization) : undefined;
        if (saved !== undefined) return saved;
        throw error;
      }
      saveEntryAgreement(organization, data ?? null);
      return data ?? null;
    },
    // 'always': the default 'online' mode PAUSES this query with no signal (no
    // data, no error), so the device copy would never be consulted.
    networkMode: 'always',
    enabled: !!organization && enabled,
    ...cacheStrategies.static,
  });
};
