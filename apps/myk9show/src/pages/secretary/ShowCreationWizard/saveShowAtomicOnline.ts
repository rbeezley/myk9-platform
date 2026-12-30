import type { QueryClient } from '@tanstack/react-query';
import type { ShowPasscodes } from '@myk9/core';
import { supabase } from '@/services/database/supabaseClient';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { useShowStore } from '@/store/showStore';
import { showQueryKeys } from '@/hooks/queries/useShowsDatabase';
import { logger } from '@/services/LoggingService';
import { OfficialsNotAssignedError } from './showSaveErrors';
import { UserRole } from '@/types/auth-types';
import type { Show } from '@/types/show-types';
import type { Club } from '@/types/club-types';
import type { JudgeDetailsMap, ShowStatus } from './show-creation-wizard-types';
import { buildCreateShowPayload } from './buildCreateShowPayload';
import { buildRuleMap } from './buildRuleMap';
import { normalizeWizardClassSelections } from './classConfigurationValidation';
import { formatClubAddress } from '@/utils/clubAddress';
import { resolvePremiumStyle } from '@/types/premium-types';
import { friendlyDbError } from '@/utils/friendlyDbError';
import type { WizardShowData, WizardTrial } from './showCreationWizardTransformers';
import type { WizardTrialView } from '@/utils/wizardTrialNames';

export interface SaveShowAtomicOnlineArgs {
  show: WizardShowData;
  trials: WizardTrial[];
  trialView: WizardTrialView;
  judgeDetails: JudgeDetailsMap;
  clubs: Club[];
  status: ShowStatus;
  queryClient: QueryClient;
  triggerSync: () => Promise<unknown>;
}

export interface SaveShowAtomicOnlineResult {
  showId: string;
  savedShow: Show;
  /**
   * Plaintext access passcodes for the new show — returned exactly once
   * for the secretary's access card. `null` when the insert_show_passcodes
   * RPC failed; the show itself still exists and the secretary can call
   * regenerate_show_passcodes to retry. After this response is consumed
   * the plaintexts cannot be recovered (only HMAC hashes are stored).
   */
  passcodes: ShowPasscodes | null;
  /** Plain-language failure shown beside the retry action when generation fails. */
  passcodeError: string | null;
}

/**
 * Online new-show path: atomic RPC create_show_with_children + local cache seed.
 * Throws on RPC failure (caller handles toast + rollback via `throw`).
 * Post-RPC IndexedDB writes are best-effort — failures trigger a sync instead
 * of surfacing to the user, because the show already exists server-side.
 */
export async function saveShowAtomicOnline(
  args: SaveShowAtomicOnlineArgs
): Promise<SaveShowAtomicOnlineResult> {
  const { show, trials, trialView, judgeDetails, clubs, status, queryClient, triggerSync } = args;

  const ruleMap = await buildRuleMap(normalizeWizardClassSelections(show.organization, trials));

  const { rpcInput, localEntities, showId } = buildCreateShowPayload(
    show,
    trials,
    judgeDetails,
    ruleMap,
    status,
    trialView
  );

  // `create_show_with_children` is defined in migration 145; cast the RPC
  // name until the Supabase type generator picks it up post-deploy.
  // TODO: drop the cast after `supabase gen types typescript` runs.
  const { error: rpcError } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>
    ) => Promise<{ error: { message: string } | null }>
  )('create_show_with_children', rpcInput as unknown as Record<string, unknown>);
  if (rpcError) {
    // Keep the SQLSTATE and diagnostics on the thrown error: a bare message
    // would let a PostgREST diagnostic read as authored text downstream.
    throw Object.assign(new Error(rpcError.message), rpcError);
  }

  // Ask the database to generate + hash + insert the 4 role passcodes in a
  // single SECURITY DEFINER call. Generation is server-side (not client-side)
  // because the global UNIQUE(passcode_hash) constraint can collide and the
  // client has no way to detect collisions before submitting — the function
  // retries internally on conflict. The returned plaintexts are the only
  // copy that will ever exist outside the database; they flow through the
  // result type for the access-card UI to display once.
  let passcodes: ShowPasscodes | null = null;
  let passcodeError: string | null = null;
  const { data: passcodeRows, error: passcodeRpcError } = await (
    supabase.rpc as unknown as (
      fn: string,
      args: Record<string, unknown>
    ) => Promise<{
      data: Array<{
        admin: string;
        judge: string | null;
        steward: string;
        exhibitor: string;
      }> | null;
      error: { message: string } | null;
    }>
  )('insert_show_passcodes', { p_show_id: showId });
  if (passcodeRpcError) {
    // The show row exists; a missing passcode set is recoverable via
    // regenerate_show_passcodes from the show settings UI. Surface the
    // failure as a warning and let the caller proceed.
    logger.warn('insert_show_passcodes failed — secretary must regenerate', 'wizard', {
      showId,
      error: passcodeRpcError.message,
    });
    passcodeError = friendlyDbError(
      passcodeRpcError,
      'Could not generate show access codes. Please try again below.'
    );
  } else if (passcodeRows && passcodeRows.length > 0) {
    const row = passcodeRows[0]!;
    passcodes = {
      admin: row.admin,
      judge: null,
      steward: row.steward,
      exhibitor: row.exhibitor,
    };
  } else {
    passcodeError = 'Could not generate show access codes. Please try again below.';
  }

  try {
    await Promise.all([
      replicatedShowsTable.set(showId, localEntities.show, false),
      ...localEntities.trials.map(t => replicatedTrialsTable.set(t.id, t, false)),
      ...localEntities.classes.map(c => replicatedClassesTable.set(c.id, c, false)),
    ]);
  } catch (cacheError) {
    logger.warn('Post-RPC IndexedDB seed failed — triggering sync', 'wizard', {
      showId,
      error: cacheError instanceof Error ? cacheError.message : String(cacheError),
    });
    triggerSync().catch(() => {
      /* best-effort */
    });
  }

  const selectedClub = clubs.find(c => c.id === show.clubId);
  const savedShow: Show = {
    id: showId,
    name: show.name,
    organization: show.organization,
    startDate: show.startDate,
    endDate: show.endDate,
    location: show.location || '',
    latitude: show.latitude ?? null,
    longitude: show.longitude ?? null,
    status: localEntities.show.status || 'draft',
    events: [],
    source: 'myK9Show',
    // MYK9-2679: the window as the RPC and the local seed just wrote it (day and time as picked).
    entryOpenDate: localEntities.show.entryOpenDate || '',
    entryCloseDate: localEntities.show.entryCloseDate || '',
    entryOpenTime: localEntities.show.entryOpenTime,
    entryCloseTime: localEntities.show.entryCloseTime,
    preEntryFee: String(show.preEntryFee ?? 0),
    dayOfShowFee: String(show.dayOfShowFee ?? 0),
    // The same value the RPC and the local seed just wrote (absent for ASCA / unset / 0), so
    // the store and query cache do not show a fee-carrying show as having none.
    ...(localEntities.show.juniorHandlerFee !== undefined &&
    localEntities.show.juniorHandlerFee !== null
      ? { juniorHandlerFee: String(localEntities.show.juniorHandlerFee) }
      : {}),
    clubId: show.clubId,
    clubName: selectedClub?.name || '',
    clubAddress: formatClubAddress(selectedClub),
    clubEmail: selectedClub?.email || '',
    logoUrl: selectedClub?.logo || '',
    coverImageUrl: selectedClub?.coverImage || '',
    accentColor: selectedClub?.accentColor || '',
    assignedJudges: (show.judgeIds ?? []).map(judgeId => ({
      judgeId,
      judgeName: judgeDetails[judgeId]?.name || 'Unknown Judge',
      assignedDate: new Date().toISOString().split('T')[0]!,
    })),
    stats: [],
    trials: [],
    startingArmbandNumber: show.startingArmbandNumber,
    acceptCheckPayments: show.acceptCheckPayments,
    acceptCashPayments: show.acceptCashPayments,
    ...(show.onlineEntriesEnabled !== undefined
      ? { onlineEntriesEnabled: show.onlineEntriesEnabled }
      : {}),
    style: resolvePremiumStyle(localEntities.show.style),
  };

  const { shows, addShowLegacy } = useShowStore.getState();
  if (!shows.some(s => s.id === showId)) {
    addShowLegacy(savedShow);
  }

  queryClient.setQueryData<Show>(showQueryKeys.detail(showId), savedShow);
  queryClient.setQueryData<Show[]>(showQueryKeys.lists(), old => {
    if (!old) return [savedShow];
    return old.some(s => s.id === showId)
      ? old.map(s => (s.id === showId ? savedShow : s))
      : [savedShow, ...old];
  });

  // Block on official-role grants. A show without its mandatory officials is
  // a worse end state than a failed save — the secretary loses access, the
  // generated premium has no contact info, and the failure mode is silent.
  // Throw if any grant fails so the wizard's catch block surfaces a real error.
  const officialGrants = [
    ...(show.officials.secretary ?? []).map(id => ({ id, role: UserRole.SECRETARY })),
    ...(show.officials.chairman ?? []).map(id => ({ id, role: UserRole.CHAIRMAN })),
    ...(show.officials.steward ?? []).map(id => ({ id, role: UserRole.STEWARD })),
  ];
  const grantResults = await Promise.allSettled(
    officialGrants.map(async grant => {
      const { error } = await supabase.rpc('grant_show_official', {
        p_person_id: grant.id,
        p_role_name: grant.role,
        p_show_id: showId,
      });
      if (error) throw error;
    })
  );
  const grantFailures = grantResults.filter(r => r.status === 'rejected');
  grantFailures.forEach(r => {
    const err = (r as PromiseRejectedResult).reason;
    logger.warn('Failed to grant official role', 'wizard', {
      error: err instanceof Error ? err.message : String(err),
    });
  });
  queryClient.invalidateQueries({ queryKey: ['shows', showId, 'officials'] });
  if (grantFailures.length > 0) {
    // The show row is committed at this point. Signal a PARTIAL success so the
    // caller keeps it and stops inviting a retry -- a second press would mint a
    // new UUID and create a duplicate show.
    // Carry the one-shot passcodes: this throw happens AFTER
    // insert_show_passcodes, and the plaintexts cannot be recovered.
    throw new OfficialsNotAssignedError(showId, grantFailures.length, {
      showName: savedShow.name,
      passcodes,
      passcodeError,
    });
  }

  queryClient.invalidateQueries({ queryKey: ['shows', showId, 'schedule-timeline'] });

  return { showId, savedShow, passcodes, passcodeError };
}
