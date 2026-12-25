import { useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import {
  clearPersonIdentityCache,
  loadPersonIdentityCache,
  savePersonIdentityCache,
} from './personIdentityCache';
import type { PersonIdentityLookup, PersonIdentityState } from './authContextTypes';

export interface PersonProfile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  status: string | null;
}

export function usePersonIdentity(userId: string | undefined): {
  userProfile: PersonProfile | null | undefined;
  personId: string | null;
  personIdentityState: PersonIdentityState;
  hasUsablePersonId: boolean;
  /** The confirmed first name, else the one cached with the pairing. */
  firstName: string | null;
  lookup: PersonIdentityLookup;
} {
  const {
    data: userProfile,
    dataUpdatedAt: userProfileUpdatedAt,
    isPlaceholderData,
    isError,
    isFetching,
    refetch,
  } = useQuery<PersonProfile | null>({
    queryKey: ['userProfile', userId],
    queryFn: async () => {
      if (!userId) return null;

      const { data, error } = await supabase
        .from('people')
        .select('id, first_name, last_name, email, status')
        .eq('auth_user_id', userId)
        .maybeSingle();

      if (error) {
        logger.warn('Could not fetch user profile', 'context', {
          code: error.code,
          message: error.message,
        });
        throw error;
      }

      return data as PersonProfile | null;
    },
    enabled: !!userId,
    // The app-wide query client keeps previous data while changing keys for
    // fast navigation. A person profile is account-scoped, so that behavior
    // would briefly pair account B with account A's person id.
    placeholderData: () => undefined,
    // MYK9-1308: no interval here. A suspension or profile change is picked up
    // on the next window focus or tab-visible (at most once per staleTime), the
    // next reconnect, the next TOKEN_REFRESHED / USER_UPDATED, or at most 15
    // minutes on a screen that stays visible: useRbacLifecycle's safety net
    // invalidates this key. The app-wide client turns focus refetch off, so opt
    // in here.
    staleTime: 60 * 1000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });

  const cachedPersonIdentity = useMemo(
    () => (userId ? loadPersonIdentityCache(userId) : null),
    [userId]
  );
  const authoritativeUserProfile = isPlaceholderData ? undefined : userProfile;
  // Keyed on "a lookup for this user has ever succeeded", not on the current
  // isSuccess: a failed background refetch sets status 'error' but keeps the
  // confirmed data, and must not demote a confirmed identity to unresolved.
  // dataUpdatedAt is per query key, so a userId change still starts at 0.
  const authoritativeLookupSucceeded = userProfileUpdatedAt > 0 && !isPlaceholderData;
  const personIdentityState: PersonIdentityState = !userId
    ? 'unresolved'
    : authoritativeLookupSucceeded
      ? authoritativeUserProfile?.id
        ? 'resolved'
        : 'missing'
      : 'unresolved';
  const personId =
    personIdentityState === 'missing'
      ? null
      : (authoritativeUserProfile?.id ?? cachedPersonIdentity?.personId ?? null);

  // MYK9-1675: `unresolved` conflates "still asking" with "asked and failed".
  // Consumers that must not wait forever (the scoresheet gate) need the split,
  // plus a way to ask again; failure only counts while no lookup has succeeded.
  const lookup = useMemo<PersonIdentityLookup>(
    () => ({
      fetching: isFetching,
      failed: isError && !authoritativeLookupSucceeded,
      retry: () => void refetch(),
    }),
    [isFetching, isError, authoritativeLookupSucceeded, refetch]
  );

  // Do not clear during pre-session boot: the cached pairing is what makes a
  // cold offline session useful. Clear only after a real account transition.
  const previousAuthedUserIdRef = useRef<string | undefined>(userId);
  useEffect(() => {
    const previousUserId = previousAuthedUserIdRef.current;
    if (previousUserId && previousUserId !== userId) {
      clearPersonIdentityCache(previousUserId);
    }
    previousAuthedUserIdRef.current = userId;
  }, [userId]);

  // Re-save on every successful lookup (dataUpdatedAt), so cachedAt tracks the
  // last confirmation rather than the first one of this session.
  useEffect(() => {
    if (!userId || !authoritativeLookupSucceeded) return;
    if (authoritativeUserProfile?.id) {
      savePersonIdentityCache(
        userId,
        authoritativeUserProfile.id,
        authoritativeUserProfile.first_name
      );
    } else {
      clearPersonIdentityCache(userId);
    }
  }, [
    userId,
    authoritativeUserProfile?.id,
    authoritativeUserProfile?.first_name,
    authoritativeLookupSucceeded,
    userProfileUpdatedAt,
  ]);

  const firstName = authoritativeUserProfile
    ? authoritativeUserProfile.first_name
    : personIdentityState === 'missing'
      ? null
      : (cachedPersonIdentity?.firstName ?? null);

  return {
    userProfile: authoritativeUserProfile,
    personId,
    personIdentityState,
    hasUsablePersonId: Boolean(personId),
    firstName,
    lookup,
  };
}
