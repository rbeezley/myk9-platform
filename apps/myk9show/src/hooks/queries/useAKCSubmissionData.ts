// apps/myk9show/src/hooks/queries/useAKCSubmissionData.ts

import { useQuery } from '@tanstack/react-query';
import { isPendingEntryStatus } from '@/features/_shared/entryPendingStatus';
import { queryKeys } from '@/lib/queryClient';
import { supabase } from '@/services/database/supabaseClient';
import { compareRunOrder, readAllEntryPages } from '@/services/database/entries/entryPagedRead';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import { useAuthContext } from '@/hooks/useAuthContext';
import {
  resolveDogIdentityForOrganization,
  type DogRegistrationLike,
} from '@/features/dogs/identity';
import { resultsDeadlineCoversTrialType } from '@/features/registries/closeoutDuties';
import { parseAKCResultStatus } from '@myk9/secretary';
import type {
  AKCSubmissionData,
  AKCSubmissionEntry,
  SubmissionShow,
  SubmissionTrial,
} from '@myk9/secretary';

/** The submission data plus how many entries were left out because nobody has accepted them. */
export type AKCSubmissionDataWithWaiting = AKCSubmissionData & { waitingReviewCount: number };

/**
 * MYK9-2703: an entry still waiting for review is not in the class, so it is neither a run nor an
 * NQ. Any recorded result or any day-of check-in state (checked in, pulled, ...) means the dog
 * was in the class and keeps its row: dropping a scored or absent dog is the one direction a
 * re-send cannot undo.
 */
function isWaitingForReview(row: {
  entry_status: string | null;
  result_status: string | null;
  check_in_status: string | null;
}) {
  // The Entries review lane's own rule: in-ring and absent dogs are not pending here.
  if (!isPendingEntryStatus(row.entry_status)) return false;
  const result = parseAKCResultStatus(row.result_status);
  if (result != null && result !== 'pending') return false;
  const checkIn = (row.check_in_status ?? '').trim().toLowerCase();
  return checkIn === '' || checkIn === 'no-status';
}

/**
 * Rows for an id list, one URL-sized batch at a time (MYK9-3505). Any failed batch throws: a
 * missing dog, registration or owner would put blanks in the file AKC receives.
 */
async function readByIds<T>(
  ids: string[],
  read: (batch: string[]) => PromiseLike<{ data: unknown; error: unknown }>
): Promise<T[]> {
  const results = await Promise.all(chunk(ids, ID_CHUNK_SIZE).map(batch => read(batch)));
  return results.flatMap(({ data, error }) => {
    if (error) throw error;
    return (data ?? []) as T[];
  });
}

export function useAKCSubmissionData(showId: string) {
  const { user } = useAuthContext();

  return useQuery({
    queryKey: queryKeys.akcSubmissionData(showId),
    queryFn: async (): Promise<AKCSubmissionDataWithWaiting> => {
      // Round 1: show + club, secretary profile, trials, entries — all parallel
      // (entries only need show_id, not trialIds, so can run upfront)
      const [showRes, secretaryRes, trialsRes, pagedEntries] = await Promise.all([
        supabase.from('shows').select('id, name, club_id, clubs(name)').eq('id', showId).single(),
        supabase
          .from('people')
          .select('first_name, last_name, email')
          .eq('auth_user_id', user!.id)
          .maybeSingle(),
        supabase
          .from('trials')
          .select('id, event_number, date, trial_number, name, trial_type')
          .eq('show_id', showId)
          .is('deleted_at', null)
          .order('date'),
        // MYK9-3505: one response holds at most 1,000 rows, so the read is paged. A failed
        // page throws, so the page never builds a file from part of the show.
        readAllEntryPages(
          () =>
            supabase
              .from('view_authenticated_entry_results')
              .select(
                'id, dog_id, class_id, trial_id, armband, search_time_seconds, final_placement, result_status, entry_status, check_in_status, run_order'
              )
              .eq('show_id', showId)
              .is('deleted_at', null),
          'akc_submission_read'
        ),
      ]);

      if (showRes.error) throw showRes.error;
      if (trialsRes.error) throw trialsRes.error;

      const showRow = showRes.data;
      const clubRow = showRow.clubs as { name: string } | null;
      const secretaryRow = secretaryRes.data;
      const trialRows = (trialsRes.data ?? []) as Array<{
        id: string;
        event_number: string | null;
        date: string;
        trial_number: string | null;
        name: string;
        trial_type?: string | null;
      }>;

      const show: SubmissionShow = {
        id: showRow.id as string,
        name: showRow.name as string,
        clubName: clubRow?.name ?? null,
        date: null,
        clubLicenseNumber: null,
        secretaryName: secretaryRow
          ? `${secretaryRow.first_name} ${secretaryRow.last_name}`.trim()
          : null,
        secretaryEmail: secretaryRow?.email ?? null,
      };

      // MYK9-2157: the AKC Scent Work export covers Scent Work trials only. Same discipline
      // rule as the closeout finish list, so the two never disagree. Classes are read only for
      // these trials, so entries of any other discipline (FastCAT, ...) drop out below.
      const scentTrialRows = trialRows.filter(t => resultsDeadlineCoversTrialType(t.trial_type));

      const trials: SubmissionTrial[] = scentTrialRows.map(t => ({
        id: t.id,
        trialNumber: t.trial_number ?? 1,
        date: t.date,
        judgeName: '',
        organization: 'AKC',
        sportType: 'scent_work',
        eventNumber: t.event_number,
      }));

      const trialIds = scentTrialRows.map(t => t.id);

      if (trialIds.length === 0) {
        return { show, trials, entries: [], waitingReviewCount: 0 };
      }

      // Round 2: classes (needs trialIds from Round 1)
      const classesRes = await supabase
        .from('classes')
        .select('id, element, level, section, time_limit_seconds, trial_id, name')
        .in('trial_id', trialIds)
        .is('deleted_at', null);

      if (classesRes.error) throw classesRes.error;

      const classRows = (classesRes.data ?? []) as Array<{
        id: string;
        element: string | null;
        level: string | null;
        section: string | null;
        time_limit_seconds: number | null;
        trial_id: string;
        name: string;
      }>;
      const entryRows = pagedEntries.sort(compareRunOrder) as Array<{
        id: string;
        dog_id: string | null;
        class_id: string | null;
        trial_id: string | null;
        armband: string | null;
        search_time_seconds: number | null;
        final_placement: number | null;
        result_status: string | null;
        entry_status: string | null;
        check_in_status: string | null;
        run_order: number | null;
      }>;

      const classMap = new Map(classRows.map(c => [c.id, c]));
      const classEntries = entryRows.filter(
        e => e.dog_id && e.class_id && classMap.has(e.class_id)
      );
      const waitingReviewCount = classEntries.filter(isWaitingForReview).length;
      const validEntries = classEntries.filter(e => !isWaitingForReview(e));
      const dogIds = [...new Set(validEntries.map(e => e.dog_id!))] as string[];

      if (dogIds.length === 0) {
        return { show, trials, entries: [], waitingReviewCount };
      }

      // Round 3: dogs + dog registrations — parallel.
      //
      // MYK9-90: registration number, registered name, and breed come from the
      // AKC `dog_registrations` row, NOT from `dogs.akc_number` (a
      // pre-normalization column nothing writes — NULL for every row, which is
      // why every submission shipped a blank registration number).
      //
      // The organization filter is applied in TypeScript rather than as
      // `.eq('organization', 'AKC')`, because that column is free text and has
      // drifted: the database holds both `AKC` and `AKC (American Kennel
      // Club)`. The old equality filter matched only the minority spelling.
      const [dogRows, registrationRows] = await Promise.all([
        readByIds<{
          id: string;
          sex: string | null;
          owner_id: string | null;
          name: string;
          call_name: string | null;
        }>(dogIds, batch =>
          supabase.from('dogs').select('id, sex, owner_id, name, call_name').in('id', batch)
        ),
        readByIds<DogRegistrationLike & { dog_id: string }>(dogIds, batch =>
          supabase
            .from('dog_registrations')
            // `id` and `created_at` are the resolver's tiebreak fields and must be
            // selected, not just the display columns. `UNIQUE (dog_id,
            // organization)` is an EXACT-STRING constraint (verified against the
            // applied schema), so one dog may legitimately hold both an `AKC` row
            // and an `AKC (American Kennel Club)` row. Both normalize to AKC, so
            // the resolver sees two candidates; without these fields the
            // comparator ties and falls back to unspecified PostgREST row order,
            // and the submitted registration number could vary between runs.
            //
            // `is_primary` is live and must survive this organization-scoped read
            // so duplicate normalized organization rows use the same ordering as
            // every other registration surface.
            .select(
              'dog_id, id, created_at, is_primary, organization, registration_number, registered_name, breed, variety'
            )
            .in('dog_id', batch)
        ),
      ]);

      const dogMap = new Map(dogRows.map(d => [d.id, d]));

      const registrationsByDog = new Map<string, DogRegistrationLike[]>();
      for (const row of registrationRows) {
        const list = registrationsByDog.get(row.dog_id);
        if (list) list.push(row);
        else registrationsByDog.set(row.dog_id, [row]);
      }

      const ownerIds = [
        ...new Set(
          [...dogMap.values()].map(d => d.owner_id).filter((id): id is string => id != null)
        ),
      ];

      // Round 4: owners
      const ownerRows = await readByIds<{
        id: string;
        first_name: string;
        last_name: string;
        street_address: string | null;
        city: string | null;
        state: string | null;
        zip_code: string | null;
        country: string | null;
      }>(ownerIds, batch =>
        supabase
          .from('people')
          .select('id, first_name, last_name, street_address, city, state, zip_code, country')
          .in('id', batch)
      );

      const ownerMap = new Map(
        ownerRows.map(o => [
          o.id,
          {
            name: `${o.first_name} ${o.last_name}`.trim(),
            address: {
              street: o.street_address,
              city: o.city,
              state: o.state,
              zip: o.zip_code,
              country: o.country,
            },
          },
        ])
      );

      // Build AKCSubmissionEntry array
      const entries: AKCSubmissionEntry[] = validEntries.map(e => {
        const cls = classMap.get(e.class_id!)!;
        const dog = dogMap.get(e.dog_id!);
        const owner = dog?.owner_id ? ownerMap.get(dog.owner_id) : null;
        const akcIdentity = resolveDogIdentityForOrganization(
          registrationsByDog.get(e.dog_id!),
          'AKC'
        );

        const dogGender: 'D' | 'B' | null =
          dog?.sex === 'Male' ? 'D' : dog?.sex === 'Female' ? 'B' : null;

        return {
          // SubmissionEntry base fields
          // MYK9-90 §5.2 — the call name leads. `dogs.name` is a nullable legacy
          // alias that is NULL for every dog created after that migration, so
          // reading it alone would put a blank dog name on an AKC submission.
          // The registered name is separate and comes from the AKC registration
          // (`dogRegisteredName` below).
          dogName: dog?.call_name ?? dog?.name ?? '',
          // Empty, never a placeholder. `SubmissionEntry.breed` is a non-null
          // string in @myk9/secretary, so an unregistered dog contributes ''
          // rather than a guess — the app must not invent a breed.
          breed: akcIdentity.breed ?? '',
          registrationNumber: akcIdentity.registrationNumber,
          handlerName: '',
          className: cls.name,
          element: cls.element ?? '',
          level: cls.level ?? '',
          section: cls.section ?? null,
          resultCode: e.result_status,
          searchTimeSeconds: e.search_time_seconds,
          totalFaults: null,
          finalPlacement: e.final_placement,
          // Null stays null (never 0): the submission page blocks sending an entry
          // with no armband rather than reporting a catalog number of 0 to AKC.
          armbandNumber: e.armband != null ? Number(e.armband) : null,
          trialId: e.trial_id ?? '',
          classId: e.class_id ?? '',
          // AKCSubmissionEntry fields
          dogRegisteredName: akcIdentity.registeredName,
          dogGender,
          ownerName: owner?.name ?? null,
          ownerAddress: owner?.address ?? null,
          timeLimitSeconds: cls.time_limit_seconds,
          entryStatus: e.entry_status,
          checkInStatus: e.check_in_status,
          // Narrowed at the boundary (MYK9-323 AC2). PostgREST hands back
          // `string | null`; anything outside the CHECK constraint becomes
          // null, which reads downstream as "no result recorded" and blocks
          // the submission rather than shipping as NQ.
          resultStatus: parseAKCResultStatus(e.result_status),
        };
      });

      return { show, trials, entries, waitingReviewCount };
    },
    enabled: !!showId && !!user,
    // MYK9-2703: who is in the class is a server fact a review decision changes, so the file is
    // read fresh each time the page opens rather than kept from an earlier visit.
    // Dropped from the cache when the page closes, so a return shows loading (or the read's error),
    // never the earlier file, until the fresh read lands.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
    // MYK9-2735: opt out of the global keep-previous placeholder (lib/queryClient.ts). The page
    // re-keys this query when the registry changes, and the placeholder would keep showing the
    // earlier file (Download, Send and Record acting on it) while the fresh read runs.
    placeholderData: () => undefined,
  });
}
