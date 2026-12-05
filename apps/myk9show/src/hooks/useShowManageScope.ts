import { useMemo } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useShowStore } from '@/store/showStore';
import { useShowQuery } from '@/hooks/queries/useShowsDatabase';
import { canManageShowSurface, hasClubSecretaryGrant } from '@/utils/roleScopes';
import { ScopeType, UserRole } from '@/types/auth-types';

/** The legacy club secretary role name `is_trial_secretary` also accepts. */
const TRIAL_SECRETARY = 'trial_secretary';

/**
 * Where the "may this viewer manage this show?" question currently stands.
 *
 * - `resolved`     — the answer is final; read `canManage`.
 * - `resolving`    — the owning club is not known YET (cold store, show read in
 *                    flight). `canManage` is false, but a caller must HOLD rather
 *                    than render the denied surface, or a legitimate secretary
 *                    sees the exhibitor view flash before the staff one.
 * - `unavailable`  — the show read settled without a show (not found, soft-deleted,
 *                    offline with a cold replication store). The answer is a
 *                    permanent false for this render; callers surface a degraded
 *                    state instead of silently demoting the viewer.
 */
export type ShowManageScopeStatus = 'resolved' | 'resolving' | 'unavailable';

export interface ShowManageScope {
  status: ShowManageScopeStatus;
  /**
   * May operate this show's CLASS LIFECYCLE controls (Edit Class, Delete Class).
   * Scoped, and includes a club admin of the owning club — matching the server
   * predicate `is_site_admin() OR is_club_admin(club) OR is_trial_secretary(club)`.
   * Fail-closed in every non-`resolved` state.
   */
  canManage: boolean;
  /**
   * May use the show-day OPERATIONAL surface: the secretary run sheet and the
   * show-wide entry read.
   *
   * STRICTLY NARROWER than {@link canManage}. It additionally requires a
   * secretary grant in this show's club, because a club admin manages their club's classes WITHOUT being
   * show-day operational staff — they keep lifecycle controls and read the
   * public class entries, not the secretary cache. Collapsing the two grants a
   * club admin the run sheet and a show-wide entry query they never had
   * (caught by the Codex gate on #2183).
   */
  canOperate: boolean;
  /**
   * Holds a secretary role ANYWHERE (the global role, or a club `trial_secretary`
   * scope) — unscoped, so never a grant on its own. Exposed only so a caller can keep showing the staff
   * surface to operational staff while {@link status} is still settling, which
   * is the one decision that needs the role before the scope is known.
   */
  hasOperationalStaffRole: boolean;
  /** The owning club, once known. */
  clubId: string | undefined;
}

/**
 * THE canonical show-ownership gate for every surface that scopes management
 * rights to the show's owning club (MYK9-464).
 *
 * Callers used to each re-derive this: read the show from the store, fall back
 * to a query, then hand-roll booleans for the loading and not-found windows.
 * Every such caller drifted from the others, and each fix for one window opened
 * another (see the PR #2180 review history). This hook owns all three states so
 * there is exactly one place where the transitions are defined and tested.
 *
 * Two short-circuits keep the common cases free of any resolution window at all:
 *
 * 1. A site admin manages every show, so their answer never depends on the club
 *    id — they are never held, and never demoted when the show read fails.
 * 2. A viewer holding NO club-staff role can never manage any show, so they pay
 *    for no show read and are never held either. This is the public/exhibitor
 *    path, i.e. most traffic.
 *
 * @param showId The show to scope against. Pass `undefined` when it is not yet
 *   known (e.g. a class page whose parent trial has not resolved); that reads as
 *   `resolving` for a viewer who could otherwise manage it.
 */
export function useShowManageScope(showId: string | undefined): ShowManageScope {
  const { hasRole, userWithRoles } = useAuthContext();
  // Derived from `hasRole`, not read off the context, so this hook has ONE
  // source of role truth. AuthContext defines both as exactly these calls
  // (context/AuthContext.tsx:322-323); taking both inputs let them drift.
  const isAdmin = hasRole(UserRole.SITE_ADMIN);
  const isSecretary = hasRole(UserRole.SECRETARY);
  // `trial_secretary` is not a UserRole, so `hasRole` never sees it; the server's
  // `is_trial_secretary(club)` counts it, on its club scope alone (MYK9-2634).
  const hasTrialSecretaryScope = (userWithRoles?.scopes ?? []).some(
    scope => scope.scopeType === ScopeType.CLUB && scope.roleId === TRIAL_SECRETARY
  );
  const isOperationalStaff = isSecretary || hasTrialSecretaryScope;
  const { shows } = useShowStore();

  // Offline-durable source first: the replicated show store. A management deep
  // link must resolve ownership with no network (CLAUDE.md § offline-first).
  const storedShow = useMemo(
    () => (showId ? shows.find(show => show.id === showId) : undefined),
    [shows, showId]
  );

  const couldManageSomeShow = isAdmin || isOperationalStaff || hasRole(UserRole.CLUB_ADMIN);
  // Only viewers who could possibly manage a show need the ownership read.
  // `useShowQuery` no-ops on an empty id, which keeps this hook unconditional.
  const needsShowRead = couldManageSomeShow && !isAdmin && !!showId && !storedShow;
  const {
    data: queriedShow,
    isLoading: queriedShowLoading,
    isPlaceholderData,
    isError: queriedShowFailed,
  } = useShowQuery(needsShowRead ? showId : '');

  return useMemo(() => {
    // (1) Site admin: global, so ownership never enters into it.
    if (isAdmin) {
      return {
        status: 'resolved',
        canManage: true,
        canOperate: true,
        hasOperationalStaffRole: true,
        clubId: storedShow?.clubId,
      };
    }

    // (2) No club-staff role anywhere: a permanent, immediate no.
    if (!couldManageSomeShow) {
      return {
        status: 'resolved',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: false,
        clubId: storedShow?.clubId,
      };
    }

    // `placeholderData: previousData` is set app-wide (lib/queryClient.ts), so a
    // show-id change inside a live component hands back the PREVIOUS show. Treat
    // that as "not yet resolved" — scoping against the wrong club is worse than
    // holding for a frame.
    const resolvedShow = storedShow ?? (isPlaceholderData ? undefined : queriedShow);
    const clubId = resolvedShow?.clubId || undefined;

    if (clubId) {
      const canManage = canManageShowSurface({
        isSecretary,
        isAdmin,
        hasRole,
        userWithRoles,
        clubId,
      });
      return {
        status: 'resolved',
        canManage,
        // The narrowing conjunct: a club admin reaches `canManage` here but is
        // not operational staff, so they keep the public entry source. The
        // secretary grant must be in THIS show's club (MYK9-2634): the server's
        // operate predicates (`is_trial_secretary(club)`) refuse a secretary of
        // another club, so a club admin here who is secretary elsewhere is a
        // club admin on this show, not its operator.
        canOperate:
          (isSecretary && hasClubSecretaryGrant(userWithRoles, clubId)) ||
          hasClubSecretaryGrant(userWithRoles, clubId, [TRIAL_SECRETARY]),
        hasOperationalStaffRole: isOperationalStaff,
        clubId,
      };
    }

    // `isPlaceholderData` alone is NOT a "still loading" signal. On a show-to-show
    // navigation react-query keeps presenting the PREVIOUS show as placeholder
    // even after the new read fails — and because that placeholder is discarded
    // above (scoping to the wrong club is worse than holding), `clubId` stays
    // undefined. Without the error term this state is `resolving` with no
    // terminating branch, and ShowManagementSectionRoute renders null forever:
    // a permanently blank management route. A failed read has SETTLED; the
    // honest answer is `unavailable`.
    if (!showId || queriedShowLoading || (isPlaceholderData && !queriedShowFailed)) {
      return {
        status: 'resolving',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: isOperationalStaff,
        clubId: undefined,
      };
    }

    return {
      status: 'unavailable',
      canManage: false,
      canOperate: false,
      hasOperationalStaffRole: isOperationalStaff,
      clubId: undefined,
    };
  }, [
    isAdmin,
    isSecretary,
    isOperationalStaff,
    hasRole,
    userWithRoles,
    couldManageSomeShow,
    storedShow,
    queriedShow,
    queriedShowLoading,
    isPlaceholderData,
    queriedShowFailed,
    showId,
  ]);
}
