// The one read of the `premium_included` switch (MYK9-2598), signed in or out.
//
// React Query owns the fresh read (server state, online-only). The device
// remembers the last fresh answer so a weak signal at a show does not put
// "Upgrade to Premium" in front of every exhibitor. Precedence:
//   1. a fresh read from this session always wins;
//   2. otherwise the remembered answer;
//   3. otherwise a failed read counts as off;
//   4. otherwise the switch is unknown (null) and callers show a neutral state.

import { useQuery } from '@tanstack/react-query';
import { fetchPremiumIncluded } from '@/services/database/entitlement/premiumIncluded';
import {
  PREMIUM_INCLUDED_QUERY_KEY,
  PREMIUM_INCLUDED_REFRESH_MS,
  readRememberedPremiumIncluded,
  rememberPremiumIncluded,
} from './premiumIncluded';

interface FreshPremiumIncluded {
  value: boolean;
  readAt: string;
}

async function readAndRemember(): Promise<FreshPremiumIncluded> {
  const value = await fetchPremiumIncluded();
  const readAt = new Date().toISOString();
  rememberPremiumIncluded(value, readAt);
  return { value, readAt };
}

export interface PremiumIncludedState {
  /** null while unknown: no fresh read, nothing remembered, and no failure yet. */
  included: boolean | null;
  /** Where `included` came from. */
  basis: 'fresh' | 'remembered' | 'failed' | 'pending';
  /** ISO time of the read behind `included`; null when failed or pending. */
  readAt: string | null;
}

export const premiumIncludedQueryOptions = {
  queryKey: PREMIUM_INCLUDED_QUERY_KEY,
  queryFn: readAndRemember,
  staleTime: PREMIUM_INCLUDED_REFRESH_MS,
  // At least every five minutes while the app is open, so the app follows a
  // change of the switch with no deploy.
  refetchInterval: PREMIUM_INCLUDED_REFRESH_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  refetchOnReconnect: true,
  // 'online' would park the read at fetchStatus 'paused' while offline, so the
  // switch would stay unknown forever with nothing remembered. Letting it fail
  // makes "no answer" read as off, which is today's paid behaviour.
  networkMode: 'always',
} as const;

export function usePremiumIncluded(): PremiumIncludedState {
  const query = useQuery(premiumIncludedQueryOptions);

  if (query.data) {
    return { included: query.data.value, basis: 'fresh', readAt: query.data.readAt };
  }
  const remembered = readRememberedPremiumIncluded();
  if (remembered) {
    return { included: remembered.value, basis: 'remembered', readAt: remembered.readAt };
  }
  if (query.isError) {
    return { included: false, basis: 'failed', readAt: null };
  }
  return { included: null, basis: 'pending', readAt: null };
}
