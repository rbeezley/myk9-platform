/**
 * Hook to check and manage exhibitor profile status
 * Used to detect if existing users need to complete onboarding
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuthContext } from './useAuthContext';
import { queryKeys } from '@/lib/queryClient';
import { logger } from '@/services/LoggingService';

export interface ExhibitorProfile {
  id: string;
  person_id: string;
  auth_user_id: string;
  default_handler_id: string | null;
  subscription_tier: 'free' | 'premium';
  subscription_expires_at: string | null;
  stripe_customer_id: string | null;
  onboarding_completed_at: string | null;
  /** Role onboarding steps finished (MYK9-970); a held role missing here gets its step once. */
  onboarded_roles: string[] | null;
  /**
   * "Show my results publicly" (MYK9-969). False — private — by default, and
   * also when the column is not there yet (migration not applied).
   */
  results_public: boolean;
  /**
   * When the account answered the one-time "Show your results publicly?" prompt
   * (MYK9-1944). Null = never answered, or the column is not there yet.
   */
  results_public_prompt_answered_at: string | null;
  created_at: string;
  updated_at: string;
  person?: {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
    profile_image: string | null;
    street_address: string | null;
    city: string | null;
    state: string | null;
    zip_code: string | null;
  };
}

export interface CreateExhibitorProfileData {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  /** Registries such as AKC print the owner's address on every entry (MYK9-1010). */
  address: {
    streetAddress: string;
    city: string;
    state: string;
    zipCode: string;
  };
}

function toPeopleAddressColumns(address: CreateExhibitorProfileData['address']) {
  return {
    street_address: address.streetAddress,
    city: address.city,
    state: address.state,
    zip_code: address.zipCode,
  };
}

// Founding-member status is no longer read from `people.early_adopter_until`
// — that column, and the optional-column machinery that guarded it (a
// conditional select, a Postgres 42703 detector, and a retry-without-column
// path), were removed with the legacy storage in task 8.2. Founding
// entitlement now comes from its grant via `useEntitlement`.
const PROFILE_SELECT = `
          *,
          person:people!person_id(
            id, first_name, last_name, email, phone, profile_image,
            street_address, city, state, zip_code
          )
        `;

// Helper to map database result to ExhibitorProfile type
function mapToExhibitorProfile(data: Record<string, unknown>): ExhibitorProfile {
  const personData =
    data.person && typeof data.person === 'object' && !('error' in (data.person as object))
      ? (data.person as ExhibitorProfile['person'])
      : undefined;

  return {
    id: data.id as string,
    person_id: data.person_id as string,
    auth_user_id: data.auth_user_id as string,
    default_handler_id: data.default_handler_id as string | null,
    // DB may still have 'pro' from old data — treat as 'premium'
    subscription_tier:
      (((data.subscription_tier as string) === 'pro'
        ? 'premium'
        : (data.subscription_tier as string)) as 'free' | 'premium') || 'free',
    subscription_expires_at: data.subscription_expires_at as string | null,
    stripe_customer_id: data.stripe_customer_id as string | null,
    onboarding_completed_at: (data.onboarding_completed_at as string | null) ?? null,
    // null = unknown: the column was not returned (not yet migrated), never "none done".
    onboarded_roles: Array.isArray(data.onboarded_roles)
      ? (data.onboarded_roles as string[])
      : null,
    results_public: data.results_public === true,
    results_public_prompt_answered_at:
      typeof data.results_public_prompt_answered_at === 'string'
        ? data.results_public_prompt_answered_at
        : null,
    created_at: (data.created_at as string) || new Date().toISOString(),
    updated_at: (data.updated_at as string) || new Date().toISOString(),
    ...(personData !== undefined && { person: personData }),
  };
}

/**
 * Hook to fetch and manage the current user's exhibitor profile
 */
export function useExhibitorProfile() {
  const { user } = useAuthContext();
  const queryClient = useQueryClient();

  // Fetch exhibitor profile for current user
  const {
    data: profile,
    isLoading,
    error,
    refetch,
    status,
  } = useQuery({
    queryKey: ['exhibitorProfile', user?.id],
    queryFn: async (): Promise<ExhibitorProfile | null> => {
      if (!user?.id) return null;

      const { data, error } = await supabase
        .from('exhibitor_profiles')
        .select(PROFILE_SELECT)
        .eq('auth_user_id', user.id)
        .maybeSingle();

      if (error) {
        logger.error('Error fetching exhibitor profile', 'useExhibitorProfile', {
          code: error.code,
          message: error.message,
          details: error.details,
        });
        throw error;
      }

      if (!data) return null;

      // The dynamic select string defeats supabase-js column inference (it
      // widens `data` to a parse-error union), so route through `unknown`.
      return mapToExhibitorProfile(data as unknown as Record<string, unknown>);
    },
    enabled: !!user?.id,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  // Create exhibitor profile for existing users who don't have one
  const createProfileMutation = useMutation({
    mutationFn: async (data: CreateExhibitorProfileData): Promise<ExhibitorProfile> => {
      if (!user?.id) throw new Error('User not authenticated');

      // First, create the person record
      const { data: person, error: personError } = await supabase
        .from('people')
        .insert({
          first_name: data.firstName,
          last_name: data.lastName,
          email: data.email,
          phone: data.phone || null,
          ...toPeopleAddressColumns(data.address),
          auth_user_id: user.id,
        })
        .select()
        .single();

      if (personError) {
        // Person might already exist (race condition with trigger)
        // Try to find existing person
        const { data: existingPerson, error: findError } = await supabase
          .from('people')
          .select('id')
          .eq('auth_user_id', user.id)
          .single();

        if (findError || !existingPerson) {
          throw personError;
        }

        // The sign-up trigger usually creates the person first, so the address
        // typed on this step must be written here or it is silently dropped.
        // .single() turns an RLS-filtered zero-row update into an error, not a silent success.
        const { error: addressError } = await supabase
          .from('people')
          .update(toPeopleAddressColumns(data.address))
          .eq('id', existingPerson.id)
          .select('id')
          .single();
        if (addressError) throw addressError;

        // Person exists, check if profile exists
        const { data: existingProfile } = await supabase
          .from('exhibitor_profiles')
          .select('*')
          .eq('auth_user_id', user.id)
          .single();

        if (existingProfile) {
          return mapToExhibitorProfile(existingProfile as Record<string, unknown>);
        }

        // Create profile for existing person
        const { data: newProfile, error: profileError } = await supabase
          .from('exhibitor_profiles')
          .insert({
            person_id: existingPerson.id,
            auth_user_id: user.id,
          })
          .select()
          .single();

        if (profileError) throw profileError;
        return mapToExhibitorProfile(newProfile as Record<string, unknown>);
      }

      // Create exhibitor profile
      const { data: profile, error: profileError } = await supabase
        .from('exhibitor_profiles')
        .insert({
          person_id: person.id,
          auth_user_id: user.id,
        })
        .select()
        .single();

      if (profileError) throw profileError;

      // Assign exhibitor role
      const { data: exhibitorRole } = await supabase
        .from('roles')
        .select('id')
        .eq('name', 'exhibitor')
        .single();

      if (exhibitorRole) {
        await supabase.from('user_roles').insert({
          user_id: person.id,
          role_id: exhibitorRole.id,
        });
      }

      return mapToExhibitorProfile(profile as Record<string, unknown>);
    },
    onSuccess: createdProfile => {
      queryClient.setQueryData(['exhibitorProfile', user?.id], createdProfile);
    },
  });

  // Mark onboarding as complete. `roleSteps` are the role steps just finished
  // (MYK9-970); they merge into onboarded_roles so each role's step runs once.
  // An existing completion stamp is kept, so a role-only rerun does not move it.
  const completeOnboardingMutation = useMutation({
    mutationFn: async (roleSteps: readonly string[]): Promise<string> => {
      if (!user?.id) throw new Error('User not authenticated');
      if (!profile?.id) throw new Error('No exhibitor profile found');

      const completedAt = new Date().toISOString();
      const completion = {
        onboarding_completed_at: profile.onboarding_completed_at ?? completedAt,
        onboarded_roles: Array.from(new Set([...(profile.onboarded_roles ?? []), ...roleSteps])),
      };

      const { error } = await supabase
        .from('exhibitor_profiles')
        .update(completion)
        .eq('id', profile.id);

      if (error) throw error;
      const completedProfile: ExhibitorProfile = {
        ...profile,
        ...completion,
        updated_at: completedAt,
      };
      queryClient.setQueryData(['exhibitorProfile', user.id], completedProfile);
      return completedAt;
    },
  });

  // Onboarding's profile step when signup already created the profile: write the
  // name, phone and mailing address onto the existing person (MYK9-1010).
  const savePersonDetailsMutation = useMutation({
    mutationFn: async (data: CreateExhibitorProfileData): Promise<void> => {
      if (!user?.id) throw new Error('User not authenticated');
      if (!profile?.person_id) throw new Error('No exhibitor profile found');

      const details = {
        first_name: data.firstName,
        last_name: data.lastName,
        phone: data.phone || null,
        ...toPeopleAddressColumns(data.address),
      };
      // .single() turns an RLS-filtered zero-row update into an error, so the step
      // never reports a save that did not happen.
      const { error } = await supabase
        .from('people')
        .update(details)
        .eq('id', profile.person_id)
        .select('id')
        .single();
      if (error) throw error;

      if (profile.person) {
        queryClient.setQueryData(['exhibitorProfile', user.id], {
          ...profile,
          person: { ...profile.person, ...details },
        } satisfies ExhibitorProfile);
      }
    },
  });

  // MYK9-3676: the entry flow adds the blank parts of the exhibitor's own address.
  // Only the parts passed are written, so nothing already on file is touched.
  const saveOwnAddressMutation = useMutation({
    // A home address never goes into the error log.
    meta: { sensitiveVariables: true },
    // Offline the save fails and says so; 'online' would pause it silently.
    networkMode: 'always',
    mutationFn: async (parts: Partial<CreateExhibitorProfileData['address']>): Promise<void> => {
      if (!user?.id) throw new Error('User not authenticated');
      if (!profile?.person_id) throw new Error('No exhibitor profile found');

      const columns = {
        ...(parts.streetAddress !== undefined && { street_address: parts.streetAddress }),
        ...(parts.city !== undefined && { city: parts.city }),
        ...(parts.state !== undefined && { state: parts.state }),
        ...(parts.zipCode !== undefined && { zip_code: parts.zipCode }),
      };
      // .single() turns an RLS-filtered zero-row update into an error.
      const { error } = await supabase
        .from('people')
        .update(columns)
        .eq('id', profile.person_id)
        .select('id')
        .single();
      if (error) throw error;

      if (profile.person) {
        queryClient.setQueryData(['exhibitorProfile', user.id], {
          ...profile,
          person: { ...profile.person, ...columns },
        } satisfies ExhibitorProfile);
      }

      // The account form sends every address field on save, so its cached copy of
      // this person must not keep the blanks.
      const fields = {
        ...(parts.streetAddress !== undefined && {
          streetAddress: parts.streetAddress,
          address: parts.streetAddress,
        }),
        ...(parts.city !== undefined && { city: parts.city }),
        ...(parts.state !== undefined && { state: parts.state }),
        ...(parts.zipCode !== undefined && { zipCode: parts.zipCode }),
      };
      queryClient.setQueriesData<{ id: string } | null>(
        { queryKey: [...queryKeys.users.all, 'currentProfile'] },
        cached => (cached?.id === profile.person_id ? { ...cached, ...fields } : cached)
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    },
  });

  // "Show my results publicly" (MYK9-969). The server reads this through the
  // account's own profile row; the self-only RLS is the only write guard needed.
  const setResultsPublicMutation = useMutation({
    mutationFn: async (resultsPublic: boolean): Promise<boolean> => {
      if (!user?.id) throw new Error('User not authenticated');
      if (!profile?.id) throw new Error('No exhibitor profile found');

      const { error } = await supabase
        .from('exhibitor_profiles')
        .update({ results_public: resultsPublic })
        .eq('id', profile.id);

      if (error) throw error;
      queryClient.setQueryData(['exhibitorProfile', user.id], {
        ...profile,
        results_public: resultsPublic,
      } satisfies ExhibitorProfile);
      return resultsPublic;
    },
  });

  // The one-time "Show your results publicly?" prompt (MYK9-1944). One write
  // records the answer and, for a yes, turns the account setting on, so the two
  // never disagree. "Keep private" writes only the answer: results_public is
  // left exactly as it was.
  const answerResultsPublicPromptMutation = useMutation({
    mutationFn: async (showPublicly: boolean): Promise<string | null> => {
      if (!user?.id) throw new Error('User not authenticated');
      if (!profile?.id) throw new Error('No exhibitor profile found');

      const answeredAt = new Date().toISOString();
      const change = {
        results_public_prompt_answered_at: answeredAt,
        ...(showPublicly ? { results_public: true } : {}),
      };
      // Conditional on a still-unanswered, still-private profile, so an answer left
      // open on one device cannot overwrite a setting changed on another (MYK9-2174).
      const { data: updated, error } = await supabase
        .from('exhibitor_profiles')
        .update(change)
        .eq('id', profile.id)
        .is('results_public_prompt_answered_at', null)
        .eq('results_public', false)
        .select('id');

      if (error) throw error;
      if (!updated || updated.length === 0) {
        // Nothing matched: the profile changed elsewhere. Show what is true now
        // instead of confirming this answer from the cached profile, and return
        // null so the prompt does not claim the answer was saved.
        await refetch();
        return null;
      }
      queryClient.setQueryData(['exhibitorProfile', user.id], {
        ...profile,
        ...change,
      } satisfies ExhibitorProfile);
      return answeredAt;
    },
  });

  return {
    profile,
    isLoading,
    error,
    refetch,
    // Derived state
    //
    // MYK9-347: every "does this user need onboarding?" answer below is only
    // meaningful once the query has actually reported. When connectivity drops
    // against an open page, TanStack parks this query at status:'pending' /
    // fetchStatus:'paused' — which is NOT loading (`isLoading` is
    // `isPending && isFetching`, and a paused query is not fetching) and NOT an
    // error. Both `!profile` and `!profile?.onboarding_completed_at` then read
    // as a confident "no", so consumers must be able to tell "no profile row"
    // from "profile unknown". `profileSettled` is that signal.
    profileSettled: status === 'success',
    needsOnboarding: !!user && status === 'success' && !profile,
    hasProfile: !!profile,
    onboardingCompleted: !!profile?.onboarding_completed_at,
    // Mutations
    createProfile: createProfileMutation.mutate,
    createProfileAsync: createProfileMutation.mutateAsync,
    isCreatingProfile: createProfileMutation.isPending,
    createProfileError: createProfileMutation.error,
    savePersonDetailsAsync: savePersonDetailsMutation.mutateAsync,
    isSavingPersonDetails: savePersonDetailsMutation.isPending,
    saveOwnAddressAsync: saveOwnAddressMutation.mutateAsync,
    isSavingOwnAddress: saveOwnAddressMutation.isPending,
    completeOnboarding: completeOnboardingMutation.mutateAsync,
    isCompletingOnboarding: completeOnboardingMutation.isPending,
    setResultsPublic: setResultsPublicMutation.mutateAsync,
    isSettingResultsPublic: setResultsPublicMutation.isPending,
    answerResultsPublicPrompt: answerResultsPublicPromptMutation.mutateAsync,
    isAnsweringResultsPublicPrompt: answerResultsPublicPromptMutation.isPending,
  };
}
