import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { countCoveredRows } from '@myk9/replication';
import {
  replicatedDogRegistrationsTable,
  replicatedEntriesTable,
  replicatedJudgeAssignmentsTable,
  replicatedShowsTable,
} from '@/services/replication';
import {
  getActiveJudgeAssignmentsForShow,
  readJudgeAssignmentsOrThrow,
} from '@/services/database/judges/assignmentReads';
import { isJudgeOnlyAtShow } from '@/features/at-show/isJudgeOnlyAtShow';
import { loadRbacPermissionsCache } from '@/context/rbacPermissionsCache';
import { isTrustExpired } from '@/context/rbacLifecycleState';
import { subscribeAtShowSyncSettled, syncAtShowData } from '@/features/at-show/atShowDataAdapter';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useOptionalReplicationSync } from '@/hooks/useOptionalReplicationSync';
import { logger } from '@/services/LoggingService';
import { getScopeOwnership } from '@/services/replication/scopeAccountStamp';
import { UserRole } from '@/types/auth-types';
import { canManageShowSurface, type ShowSurfaceViewer } from '@/utils/roleScopes';
import {
  computeOfflineReadiness,
  OFFICIAL_FORMS_SCOPE,
  type OfflineReadiness,
  type ScopeReadiness,
} from './computeOfflineReadiness';
import { hasShowForms, SHOW_FORMS_STORED_EVENT, storeShowForms } from './officialFormStore';
import {
  gatherShowStructureScopes,
  isWholeTableHydrated,
  readDogRegistrationsScope,
  toScope,
  type ScopedMeta,
} from './showStructureScopes';

type FormViewer = Pick<ShowSurfaceViewer, 'isAdmin' | 'isSecretary' | 'hasRole' | 'userWithRoles'>;

/**
 * Only this show's managers can open Reports and print its forms (MYK9-3534). The club is read
 * from the saved show row, never the network, so the answer does not wait on venue wifi. No row
 * means the `show` scope is already missing.
 */
async function canPrintShowForms(showId: string, viewer: FormViewer): Promise<boolean> {
  if (viewer.isAdmin) return true;
  const show = await replicatedShowsTable.getShowById(showId);
  return canManageShowSurface({ ...viewer, clubId: show?.clubId || undefined });
}

/**
 * The show's entries scope metadata, or null when another account (or a build
 * that stamped nothing) synced it: the entries reads refuse such a scope, so
 * the cache is not offline-ready for this account (MYK9-1133).
 */
async function readOwnEntriesMeta(showId: string): Promise<ScopedMeta | null> {
  const [meta, ownership] = await Promise.all([
    replicatedEntriesTable.getSyncMetadata(showId) as Promise<ScopedMeta | null>,
    getScopeOwnership(replicatedEntriesTable, showId),
  ]);
  return ownership === 'foreign' || ownership === 'unreadable' ? null : meta;
}

async function gatherReadiness(
  showId: string,
  userId: string,
  judge: { required: boolean; personId: string | null },
  viewer: FormViewer
): Promise<OfflineReadiness> {
  const cacheEntry = loadRbacPermissionsCache(userId);
  // A saved copy past its earliest grant expiry hydrates as exhibitor only, so it
  // does not count as offline-ready permissions (MYK9-2667).
  const permissionsCachedAt =
    cacheEntry && !isTrustExpired(cacheEntry.data) ? Date.parse(cacheEntry.cachedAt) : null;

  // The async helper goes last: if an earlier read throws while this array is
  // built, it never starts, so no rejection is left unhandled.
  const [entriesMeta, entryRows, registrations, structure] = await Promise.all([
    readOwnEntriesMeta(showId),
    replicatedEntriesTable.getEntriesByShow(showId),
    readDogRegistrationsScope(),
    gatherShowStructureScopes(showId),
  ]);
  // Read after the rows, so a delete landing in between is still counted once.
  const entryDeletes = await replicatedEntriesTable.pendingDeletes.coveredIds(showId);

  const scopes: ScopeReadiness[] = [
    structure.show,
    structure.trials,
    toScope('entries', entriesMeta, countCoveredRows(entryRows, entryDeletes)),
    structure.classes,
    registrations,
  ];

  // A judge's at-show surface is driven by useMyAtShowJudgeAssignments; with
  // no cached assignments they see "No classes assigned yet" offline even
  // though the show data is all present. Use the SAME filtered read that
  // surface uses — another judge's assignment, an inactive row, or a
  // show-level row proves nothing about what this judge can open.
  if (judge.required) {
    // Readiness is about the CACHE, not about having work: a judge with no
    // assignment in this show is accurately shown an empty list offline, so
    // table hydration is the right signal. Two exceptions still fail closed —
    // an unhydrated table, and an unresolved identity (a device that never
    // confirmed the person pairing has none to read offline).
    // A failed device read is NOT hydrated (MYK9-769): getAll() used to hand
    // back [] for it, which with 0 expected rows claimed "ready". Failing the
    // scope closed keeps the badge's truthful "Offline copy: not saved on this device" with its "Save for show day" action.
    const [assignmentsMeta, assignmentRows] = await Promise.all([
      replicatedJudgeAssignmentsTable.getSyncMetadata() as Promise<ScopedMeta | null>,
      readJudgeAssignmentsOrThrow().catch(() => null),
    ]);
    let readable = assignmentRows !== null;
    if (readable && judge.personId) {
      // Warm the filtered read the at-show surface uses, so a mismatch in that
      // path surfaces here rather than at the ring.
      try {
        await getActiveJudgeAssignmentsForShow(showId, judge.personId);
      } catch {
        readable = false;
      }
    }
    scopes.push({
      label: 'judge assignments',
      hydrated:
        readable &&
        Boolean(judge.personId) &&
        isWholeTableHydrated(assignmentsMeta, assignmentRows),
      lastSyncAt: null,
    });
  }

  // MYK9-3534: whoever can print the show's registry forms needs the blank forms too.
  if (await canPrintShowForms(showId, viewer)) {
    scopes.push({
      label: OFFICIAL_FORMS_SCOPE,
      hydrated: await hasShowForms(showId),
      lastSyncAt: null,
    });
  }

  return computeOfflineReadiness({ permissionsCachedAt, scopes });
}

/**
 * Per-show offline readiness for the badge (MYK9-203): does THIS device hold
 * the permissions cache and this show's replicated data? Recomputes on mount,
 * window focus, reconnect, and after prime(). `prime()` runs the canonical
 * at-show hydration AND a permissions refresh (which re-persists the RBAC
 * cache), then re-checks.
 *
 * Anonymous passcode sessions get no readiness at all: they have no RBAC
 * cache and never will, so the badge would be permanently — and wrongly —
 * red for them.
 */
export function useOfflineReadiness(showId: string | undefined) {
  const { user, hasRole, userWithRoles, personId, refreshPermissions, rbacAccessExpiredAt } =
    useAuthContext();
  const userId = user?.id;
  // Only a judge-ONLY account depends on the assignment cache; a secretary who
  // also judges gets the full picker, so demanding assignments from them would
  // be a false red. Same rule as AtShowClassListPage, shared to keep them so.
  const judgeAssignmentsRequired = Boolean(
    user && isJudgeOnlyAtShow({ isAnonymous: Boolean(user.is_anonymous), hasRole })
  );
  const judgePersonId = judgeAssignmentsRequired ? (personId ?? null) : null;
  const isAnonymous = user?.is_anonymous === true;
  const isAdmin = !isAnonymous && hasRole(UserRole.SITE_ADMIN);
  const isSecretary = !isAnonymous && hasRole(UserRole.SECRETARY);
  // Read through a ref, so a save already running sees a role that arrives while it runs.
  const viewerRef = useRef<FormViewer>({ isAdmin, isSecretary, hasRole, userWithRoles });
  useLayoutEffect(() => {
    viewerRef.current = { isAdmin, isSecretary, hasRole, userWithRoles };
  });
  const viewerKey = JSON.stringify([isAdmin, isSecretary, userWithRoles?.scopes]);
  const [readiness, setReadiness] = useState<OfflineReadiness | null>(null);
  const [checking, setChecking] = useState(false);
  const [priming, setPriming] = useState(false);
  const [primeFailed, setPrimeFailed] = useState(false);
  const queryClient = useQueryClient();
  const generationRef = useRef(0);
  // A background sync finishing advances lastSyncAt; re-check then so the
  // badge goes green on its own instead of waiting for a focus or a click.
  const lastSyncAt = useOptionalReplicationSync()?.status?.lastSyncAt ?? null;

  const check = useCallback(async (): Promise<OfflineReadiness | null> => {
    if (!showId || !userId || isAnonymous) {
      setReadiness(null);
      return null;
    }
    const generation = ++generationRef.current;
    setChecking(true);
    try {
      const result = await gatherReadiness(
        showId,
        userId,
        { required: judgeAssignmentsRequired, personId: judgePersonId },
        viewerRef.current
      );
      if (generationRef.current === generation) setReadiness(result);
      return result;
    } catch (error) {
      // A storage read failed, so readiness is genuinely UNKNOWN — claiming
      // either state would be a lie, and an escaped rejection here would
      // surface as an unhandled rejection from every caller's `void check()`.
      logger.warn('Offline readiness probe failed', 'app', {
        message: error instanceof Error ? error.message : String(error),
      });
      if (generationRef.current === generation) setReadiness(null);
      return null;
    } finally {
      if (generationRef.current === generation) setChecking(false);
    }
  }, [showId, userId, isAnonymous, judgeAssignmentsRequired, judgePersonId]);

  useEffect(() => {
    void check();
    // Saved access ending (rbacAccessExpiredAt) re-checks the badge without a focus event.
  }, [check, lastSyncAt, rbacAccessExpiredAt, viewerKey]);

  useEffect(() => {
    const handleRecheck = () => void check();
    window.addEventListener('online', handleRecheck);
    window.addEventListener('focus', handleRecheck);
    window.addEventListener(SHOW_FORMS_STORED_EVENT, handleRecheck);
    // The at-show page hydrates this show through syncAtShowData, which never
    // advances lastSyncAt. Without this, a check that ran before those rows
    // landed left a ready device reading "not saved on this device" (MYK9-766).
    const unsubscribeSettled = showId ? subscribeAtShowSyncSettled(showId, handleRecheck) : null;
    return () => {
      generationRef.current += 1;
      window.removeEventListener('online', handleRecheck);
      window.removeEventListener('focus', handleRecheck);
      window.removeEventListener(SHOW_FORMS_STORED_EVENT, handleRecheck);
      unsubscribeSettled?.();
    };
  }, [check, showId]);

  const prime = useCallback(async () => {
    if (!showId || isAnonymous) return;
    setPriming(true);
    setPrimeFailed(false);
    try {
      // Permissions refresh re-persists the RBAC cache (MYK9-200), healing a
      // device whose cache was missing or expired — show data alone is not
      // enough to be offline ready.
      // A FULL re-fetch of every at-show scope and the club's shows, not an
      // incremental one: that is what restores quota-evicted rows, and it
      // needs neither a server row count (which can be unavailable) nor a
      // watermark rewind (which raced other syncs and wiped the expected-row
      // counts readiness is judged by). Prime writes no sync metadata itself.
      // A forced sync also never reuses an incremental one already running,
      // usually the page's own mount-time sync (MYK9-738, MYK9-752).
      await Promise.all([
        syncAtShowData(showId, { forceFullSync: true }),
        // Shows sync is club-scoped; the unscoped sync is what the background
        // provider runs and it carries the show row.
        replicatedShowsTable.sync('', { forceFullSync: true }),
        // MYK9-3762: unscoped, like the background pass.
        replicatedDogRegistrationsTable.sync(undefined, { forceFullSync: true }),
        // Judges' at-show view is empty without their assignments cached.
        judgeAssignmentsRequired ? replicatedJudgeAssignmentsTable.sync(showId) : Promise.resolve(),
        refreshPermissions?.(),
      ]);
      // After the syncs: which forms the show needs is read from its saved trials.
      if (await canPrintShowForms(showId, viewerRef.current)) await storeShowForms(showId);
    } catch {
      // Priming needs the network, and the likeliest reason someone clicks
      // this badge is that they are already offline. Surface the failure on
      // the badge instead of throwing out of an onClick handler.
      setPrimeFailed(true);
      setPriming(false);
      await check();
      // A prime that threw part-way through may still have written rows, so
      // the rendered view is stale either way.
      await queryClient.invalidateQueries({ queryKey: ['shows'] });
      return;
    }
    setPriming(false);
    // Sync methods report network/RLS failures as `{ success: false }` rather
    // than throwing, and refreshPermissions swallows its own errors — so the
    // only trustworthy verdict is the re-check itself. Still not ready after
    // a completed prime means the prime did not work.
    const result = await check();
    setPrimeFailed(result !== null && !result.ready);

    // Priming is the only thing on screen that can rewrite the shows replica,
    // and its callers RENDER off that replica through React Query. Without
    // this, a successful prime from RingsideShowBoundary leaves the badge
    // green while the page it sits on is still showing "this show isn't saved
    // on this device" from an error/miss it cached before the prime ran — the
    // user does the right thing and nothing happens (Codex review, MYK9-205).
    // Invalidate unconditionally: a partial prime still changed local rows,
    // and re-reading them is an IndexedDB read, not a network call.
    await queryClient.invalidateQueries({ queryKey: ['shows'] });
  }, [showId, isAnonymous, judgeAssignmentsRequired, refreshPermissions, check, queryClient]);

  return { readiness, checking, priming, primeFailed, prime };
}
