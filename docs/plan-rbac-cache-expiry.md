# Plan: the saved permissions expire at the first grant's expiry (MYK9-2667)

> **Status:** Active

Owner decision (2026-12-02), option 1 on MYK9-2667: the device's copy of a user's roles and
permissions is trusted only until the earliest `expires_at` among the grants it holds. After
that instant the client treats the user as a plain exhibitor until the next successful online
refresh. PR #4720, which filtered roles one grant at a time, is closed unmerged.

## 1. The existing design and why

- `get_user_roles` returns every grant with its `expires_at`, and computes `is_active` as
  `is_active AND (expires_at IS NULL OR expires_at > NOW())`
  (`20260730110000_restrict_rbac_access_lookups.sql`). `get_effective_permissions` applies the
  same filter. So each answer is correct **at the moment it is fetched**.
- `useRbacLifecycle` keeps that answer in memory (`RbacState`) and saves it to localStorage
  (`rbacPermissionsCache.ts`, MYK9-200) so an offline cold boot still has roles. The cache keeps
  entries for up to `RBAC_CACHE_TTL_MS` (a show weekend plus travel). Refreshes are driven by
  events: focus, visibility, `online` and auth events. The one timer is a safety net,
  `RBAC_SAFETY_NET_MS` (15 minutes), which refreshes a screen that stays visible (a ringside
  tablet or kiosk). It knows nothing about grant expiry. A refresh that fails keeps the previous
  roles (`toFailedState`) and usually sets `error`.
- `PermissionChecker.checkPermission`, behind `useRBAC().checkPermission`, caches its own
  positive answers for five minutes, apart from `RbacState`.
- `AuthContext` builds `userWithRoles` from that state. When there are no active roles, and the
  state is loaded without an error, it falls back to the default exhibitor role and
  `DEFAULT_ROLE_PERMISSIONS[EXHIBITOR]`. `hasPermission` reads `effectivePermissions` and
  `effectivePermissionScopes` directly, and falls back to the default role's permissions when
  they are empty.

**The gap:** nothing ever re-evaluates the saved answer against the clock. A grant that expires
while the app is open, or while the device is offline, keeps every role and permission it gave
until a refresh succeeds. That refresh never happens offline. The cache says it is advisory and
RLS still refuses the write, but the device offers actions the server will refuse. Effective
permissions carry no per-grant link, so the client cannot remove just one grant's permissions.

## 2. The shape

One rule: **`trustedUntil` = the earliest `expires_at` among the grants in the answer where
`is_active` is true; null when none expires.**

1. A pure helper, `rbacTrustedUntil(data: UserPermissionsResponse): number | null`, sits next to
   `isRoleAssignmentCurrent` in `services/rbac/roleAssignment.ts`. An unparseable `expires_at`
   counts as no expiry, matching `isRoleAssignmentCurrent`.
2. A new state in `rbacLifecycleState.ts`, `toExpiredState(previous, at)`:
   - roles, effective permissions, scopes and scoped permissions all empty;
   - `loaded: true` and `error: null`;
   - `fromCacheAt: null`, because no saved permissions are in use any more;
   - a new field, `accessExpiredAt: at`.

   An empty, loaded, error-free state lands `AuthContext` on its existing default-exhibitor
   branch, so role and permission logic in `AuthContext` does not change. The one addition is
   plumbing: `accessExpiredAt` goes through the lifecycle return, `authContextTypes.ts` and the
   provider value as `rbacAccessExpiredAt`, with the same current-user guard as
   `rbacFromCacheAt`.

3. `toFailedState` keeps an expired state as it is. If `previous.accessExpiredAt` is set, a
   failed refresh (background, safety-net or explicit) returns `previous` unchanged, with no
   error. Exhibitor access then survives every failure until a refresh succeeds, and only a
   successful `toLoadedState` clears `accessExpiredAt`.
4. In `useRbacLifecycle`, three entry points:
   - **Cold boot from the cache:** when `trustedUntil` has passed, hydrate `toExpiredState` and
     not the cached roles. Leave the stored entry alone; the next successful load overwrites it.
   - **Warm seed:** when `trustedUntil` has passed, skip the warm seed and wait for the server.
   - **While the app runs:** one `setTimeout` per state, cleared on change, armed for
     `trustedUntil` and capped at `MAX_TIMEOUT_MS`. On wake:
     - if `Date.now()` is still before `trustedUntil` (a capped wake), re-arm for the remaining
       time and change nothing;
     - otherwise, **apply `toExpiredState` first**, clear `PermissionChecker`'s cached answers
       for the user (`rbacService.clearUserCache`), then start a refresh.

     Access drops at the deadline even while a slow refresh is still pending. A successful
     refresh then restores whatever the server still grants.

   - **Async checks:** while `accessExpiredAt` is set, `checkPermissionAsync` in the same hook
     does not call `user_has_permission`. It answers from the default exhibitor permissions
     (`DEFAULT_ROLE_PERMISSIONS[EXHIBITOR]`), so a fresh positive RPC answer cannot grant staff
     access before the full refresh lands. A successful refresh ends the expired state and
     async checks go back to the server.
5. `RbacOfflineNotice` gets one more state, read from `rbacAccessExpiredAt`. When it is set, the
   notice says the staff access saved on this device ended at that time. Its second sentence
   depends on connectivity:
   - offline: access will be checked again when the device is back online;
   - online: access is being checked now.

   It no longer says "Using your saved permissions".

6. Nothing else changes: not the server, not the TTL, not any route or guard.

**Tests:**

- Unit tests for `rbacTrustedUntil` covering null, past, future and unparseable values, and
  ignoring an inactive grant.
- Lifecycle tests with fake timers:
  - a cold-boot cache past its expiry gives the default exhibitor;
  - a cache within its expiry keeps the roles;
  - a mounted app crossing the expiry offline drops to exhibitor without a remount;
  - at the deadline, access is exhibitor while the refresh promise is still pending;
  - crossing it online refreshes and keeps a role the server still grants;
  - a failed refresh after expiry does not bring the roles back, and exhibitor access survives
    a second failure (the 15-minute safety net firing offline);
  - a capped wake before `trustedUntil` while offline changes nothing and re-arms;
  - after expiry, `useRBAC().checkPermission` does not return a staff permission it cached
    before the deadline;
  - after expiry, with the full refresh still pending, a mocked `user_has_permission` that
    answers `true` does not make `checkPermission` return a staff permission.
- One mounted `SecretaryRoute` test showing the redirect after expiry.
- An `RbacOfflineNotice` test for the expired wording, online and offline, including an
  expired-cache cold boot (where `rbacFromCacheAt` is null).

## 3. The cost, and the alternatives weighed

**Cost:** it is blunt. A user with a permanent club role plus a one-weekend secretary grant loses
the permanent role too, if the grant expires while offline, until they reconnect. Online, the
refresh that starts at the expiry instant restores what is still current within one round trip,
so a connected user briefly sees exhibitor access and then loses only the expired grant. Grants are set by secretaries and admins for a show, and usually expire after
it ends, so the offline overlap is rare.

- **Do nothing (option 3):** the server already refuses the write. This was rejected because
  the device keeps offering secretary actions after the grant ends, and the failure only shows
  up when a write bounces.
- **Per-permission expiry (option 2):** needs a migration so effective permissions name their
  grant, plus client filtering everywhere. This was rejected because it is larger and still
  depends on the clock; option 1 gives the same safety with one rule.
- **Delete the offline cache:** this undoes MYK9-200, so an offline cold boot denies every staff
  role. It was rejected because show-day reliability comes first.

## 4. Testing phase

1. Run the unit and lifecycle tests above red on `main`, then green on the branch.
2. Run `pnpm typecheck`, `pnpm lint`, the `vitest related` run on the changed modules,
   and the shuffled whole-suite run (the change adds a timer per state).
3. Browser check on localhost: give a test secretary account a grant expiring two minutes out,
   then load the desk.
   - Offline, past the expiry: the desk routes redirect and the exhibitor views remain.
   - Online, past the expiry: the refresh happens and the remaining roles are intact.
4. Review floor: `independent` (permissions). Codex reviews the implementation PR.

Implementation is one PR, one concern, on `claude/myk9-2667-*`.
