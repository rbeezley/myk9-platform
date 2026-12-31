/**
 * ringsideGrantStore — the "active ringside grant" (Phase 1c, Locked Decision #8).
 *
 * A signed-in account that enters a per-show passcode *expands* its ringside
 * role for that one show — it never impersonates and never touches the account
 * session (identity, audit, push ownership stay with the account). That
 * expansion is held here as a transient, client-only grant:
 *
 *   { showId, role, source }
 *
 * Design notes:
 * - **Zustand, not AuthContext** (plan decision 5-D): the account context stays
 *   account-only; this store is read by the `/at-show` shim alone.
 * - **Ephemeral** (plan decision 5-E): NOT persisted. Sign-out navigates the
 *   document (`window.location.href`), which wipes this in-memory state — so a
 *   grant never survives sign-out or reload. `clearGrant` is for an explicit
 *   "leave show" affordance.
 * - **Set by the 1b confirmation flow.** This PR (1c) ships the model + the
 *   precedence wiring; the smart-input field and confirmation dialog that call
 *   `setGrant` land in Phase 1b. With no grant set, role resolution falls back
 *   to the account RBAC mapping (current behavior — see `resolveRingsideAccess`).
 */

import { create } from 'zustand';
import type { User } from '@supabase/supabase-js';
import type { UserRole as RingsideRole } from '@myk9/ringside';
import { persistRingsideClaim } from '@/features/at-show/ringsideClaimCache';

export interface RingsideGrant {
  /** The show this grant is scoped to. A grant for show X never applies to Y. */
  showId: string;
  /** Session identity confirmed with the passcode claim. */
  authUserId?: string;
  /** The ringside role the grant confers (from `validate-passcode`). */
  role: RingsideRole;
  /** Original normalized passcode, kept in memory only for ringside presence RPCs. */
  passcode?: string;
  /**
   * Display name the anonymous user optionally typed at passcode entry. Powers
   * show presence so a passcode-only judge/steward shows a real name (not just
   * "Judge"). Display-only — never an authz signal. Absent for signed-in grants
   * (those carry the account's own name).
   */
  name?: string;
  /**
   * Stable per-session id for an ANONYMOUS grant (minted once at passcode entry).
   * It is this device's presence channel key + dedup key, since an anonymous
   * user has no account `user.id`. Ephemeral by construction: a reload wipes the
   * grant, so a fresh session gets a fresh id. Unset for signed-in grants.
   */
  sessionId?: string;
  /**
   * How the grant was obtained. `'passcode'` is the only source today
   * (account + passcode merge); `'account'` is reserved for future use.
   */
  source: 'passcode' | 'account';
  /**
   * True ONLY for a grant restored by `useRehydrateRingsideGrant`'s offline
   * fallback (`ringsideClaimCache.ts`) — a cached echo of a claim last
   * confirmed against a live session, not a live confirmation itself. Marks
   * the grant as revalidate-on-reconnect: once the device is back online and
   * `useAuthContext().user` definitively resolves to no user, this grant is
   * known-stale and is cleared rather than left admitting the ring on
   * unconfirmed state (Codex review, MYK9-834). Every other `setGrant` call
   * (entry-time, claim-derived on reload, the 1b account-merge confirmation)
   * omits this — the offline-reload race those already tolerate (see
   * `AtShowAccessGate.test.tsx`'s "admits an anonymous user with a matching
   * passcode grant") must never be swept up by this same-day-only guard.
   */
  unconfirmedOffline?: boolean;
}

interface RingsideGrantState {
  activeGrant: RingsideGrant | null;
  /** Attach a show-scoped grant (called by the 1b confirmation flow). */
  setGrant: (grant: RingsideGrant) => void;
  /** Drop the grant (explicit "leave show"). */
  clearGrant: () => void;
  /**
   * True for the brief window between a passcode REVOCATION clearing the
   * grant and its anon-session signOut() actually completing (see
   * `ringsidePasscodeRevocation.ts`). `clearGrant` fires synchronously so the
   * gate reacts immediately, but the still-present anon session's claim is
   * only invalidated once signOut() resolves. Without this flag,
   * `useRehydrateRingsideGrant` would see "no grant, but a claim-shaped
   * app_metadata" in that gap and re-admit the just-revoked user. Set/cleared
   * ONLY by `ringsidePasscodeRevocation.ts` — never by a normal reload path.
   */
  suppressRehydration: boolean;
  setSuppressRehydration: (value: boolean) => void;
}

export const useRingsideGrantStore = create<RingsideGrantState>()(set => ({
  activeGrant: null,
  setGrant: grant => {
    // Every confirmed passcode grant — account-less or account-expansion,
    // whether attached here directly (SmartSignInPage) or re-derived by
    // `useRehydrateRingsideGrant` — snapshots into the offline-reload fallback
    // cache. This is the one choke point every successful passcode entry
    // passes through (MYK9-834): persisting only from the rehydrate hook's own
    // effect missed the normal case, where `setGrant` is called directly and
    // the store already holding a grant short-circuits that effect entirely.
    if (grant.source === 'passcode' && !grant.unconfirmedOffline) {
      persistRingsideClaim({
        showId: grant.showId,
        role: grant.role,
        ...(grant.authUserId ? { authUserId: grant.authUserId } : {}),
      });
    }
    set({ activeGrant: grant });
  },
  // Symmetric with `setGrant`'s auto-persist: every path that ends ringside
  // access for this device — explicit "leave show", passcode revocation, or
  // `useRehydrateRingsideGrant` discovering an offline-fallback grant is now
  // stale (MYK9-834) — goes through here, so the offline-reload cache is
  // purged at the same single choke point rather than at each call site.
  clearGrant: () => {
    persistRingsideClaim(null);
    set({ activeGrant: null });
  },
  suppressRehydration: false,
  setSuppressRehydration: value => set({ suppressRehydration: value }),
}));

/**
 * Precedence + show-scoping resolver (pure).
 *
 * Returns the grant's role ONLY when it is scoped to `showId`; otherwise null
 * so the caller falls back to the account RBAC mapping. This is the explicit
 * guard behind Locked Decision #8's rule: a passcode for show X must never
 * elevate the account's view of show Y.
 */
export function selectGrantRoleForShow(
  grant: RingsideGrant | null,
  showId: string | undefined
): RingsideRole | null {
  if (!grant || !showId) return null;
  return grant.showId === showId ? grant.role : null;
}

const RINGSIDE_ROLES: readonly RingsideRole[] = ['admin', 'judge', 'steward', 'exhibitor'];

function isRingsideRole(value: unknown): value is RingsideRole {
  return typeof value === 'string' && (RINGSIDE_ROLES as readonly string[]).includes(value);
}

/**
 * Reads the forge-proof `ringside_passcode` claim straight off a Supabase
 * session's `app_metadata` (stamped server-side by `validate-passcode`, never
 * client-writable — see `docs/plan-ringside-entries-read-authz.md` Phase C).
 *
 * This exists to REHYDRATE `ringsideGrantStore` after a hard reload wipes it
 * (the store is deliberately not persisted — see the module docstring — but
 * Supabase's own session persistence survives reload, so the claim is still
 * there). Returns the role only when the claim is present, correctly marked,
 * and scoped to `showId` — the same show-scoping rule as
 * `selectGrantRoleForShow`. Pure derivation only; callers still go through
 * `setGrant` to actually repopulate the store (see `useRehydrateRingsideGrant`).
 */
export function deriveRingsideRoleFromClaim(
  user: Pick<User, 'is_anonymous' | 'app_metadata'> | null | undefined,
  showId: string | undefined
): RingsideRole | null {
  if (!user?.is_anonymous || !showId) return null;
  const claim = user.app_metadata as
    { kind?: unknown; show_id?: unknown; ringside_role?: unknown } | undefined;
  if (claim?.kind !== 'ringside_passcode') return null;
  if (claim.show_id !== showId) return null;
  return isRingsideRole(claim.ringside_role) ? claim.ringside_role : null;
}

/**
 * The show a passcode session was opened for, or null. Used to lead the person back to it
 * (MYK9-3853). It admits nobody: `AtShowAccessGate` and the server still decide.
 */
export function deriveRingsideShowIdFromClaim(
  user: Pick<User, 'is_anonymous' | 'app_metadata'> | null | undefined
): string | null {
  const showId = (user?.app_metadata as { show_id?: unknown } | undefined)?.show_id;
  return typeof showId === 'string' && deriveRingsideRoleFromClaim(user, showId) ? showId : null;
}

/**
 * MYK9-1951: the judge a per-judge passcode belongs to. `validate-passcode` stamps
 * `ringside_person_id` into the anonymous session's claim only for a judge code; admin and
 * steward codes carry none (an empty value counts as none). Pure derivation, like the role.
 */
export function deriveRingsideJudgePersonIdFromClaim(
  user: Pick<User, 'is_anonymous' | 'app_metadata'> | null | undefined,
  showId: string | undefined
): string | null {
  if (deriveRingsideRoleFromClaim(user, showId) !== 'judge') return null;
  const personId = (user?.app_metadata as { ringside_person_id?: unknown } | undefined)
    ?.ringside_person_id;
  return typeof personId === 'string' && personId.length > 0 ? personId : null;
}
