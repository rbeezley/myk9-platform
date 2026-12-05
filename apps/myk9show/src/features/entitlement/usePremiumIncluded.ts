// The one read of the `premium_included` switch (MYK9-2598), signed in or out.
//
// React Query owns the fresh read (server state, online-only). The device
// remembers the last fresh answer so a weak signal at a show does not put
// "Upgrade to Premium" in front of every exhibitor. Precedence:
//   1. a fresh read from this session always wins;
//   2. otherwise the remembered answer;
//   3. otherwise the switch is unknown (null), even after a failed read, and
//      callers show a neutral state. Only a successful read is ever "off".
// The server decides every save, so a remembered "on" only shapes what shows.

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
  /** null while unknown: no fresh read and nothing remembered. */
  included: boolean | null;
  /** ISO time of the successful read behind `included`; null while unknown. */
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
  // 'online' would park the read at fetchStatus 'paused' while offline; this
  // lets it fail and retry on reconnect. A failure leaves the switch unknown.
  networkMode: 'always',
} as const;

export function usePremiumIncluded(): PremiumIncludedState {
  const query = useQuery(premiumIncludedQueryOptions);

  if (query.data) {
    return { included: query.data.value, readAt: query.data.readAt };
  }
  const remembered = readRememberedPremiumIncluded();
  if (remembered) {
    return { included: remembered.value, readAt: remembered.readAt };
  }
  return { included: null, readAt: null };
}
