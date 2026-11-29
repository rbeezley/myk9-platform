# Roles & Permissions: read-only for launch

> **Status:** Active

Linear: MYK9-2564. Agreed with the owner on 2026-11-28 after a read-only walk of the Roles & Permissions console, the fourth site admin walk. The 12 findings and the baseline are in MYK9-2564. The console itself was built by `docs/archive/plan-permissions-overview-roles-console.md` (Complete); this plan takes editing out of it and changes no server code.

## The existing design, and why it is that way

- **The console was built as an editor.** The archived plan made the Overview a roles table whose rows open "the existing `/admin/permissions/roles/:roleId` editor", with a "New role" button to `/roles/new`. Its premise was that editing a role's list changes what the role can do.
- **The server never reads the list.** Of 388 live access policies, none calls `user_has_permission`, `get_effective_permissions`, `get_user_permissions` or reads `role_permissions` (read 2026-11-28). Policies and route guards check role names (`is_site_admin`, `can_manage_show`, `is_show_official`, `routes/adminRoutes.tsx`). The lookups' latest definitions (`supabase/migrations/20260730110000_restrict_rbac_access_lookups.sql`) have no caller in a policy.
- **The client does read it.** `hasPermission` (`context/AuthContext.tsx`) reads the database list at about 60 call sites, so unticking a code hides that control for the whole role while the server still accepts the action. The owner's 2026-11-27 decision (MYK9-2440) made the database the one source for the screens; that stays.
- **The writes are safe but pointless.** MYK9-1409 (#3279) moved every write into `create_role_with_permissions` and `update_role_with_permissions`, one transaction each, site admin only, behind the password step-up (MYK9-1208). They stay unchanged.
- **The page directory already doubts it.** `features/admin-help/data/pageDirectory.ts` classes Create, Edit and Clone role as `park`.

## Proposed shape: two PRs

Paths are under `apps/myk9show/src/`. No migration, no edge function, no server change.

**PR 1 (MYK9-2564): one switch, editing off.**

- Add `roleEditing: false` to `features` in `config/features.ts`, with a comment naming this plan and decision 1. One switch for every editing control, so a later "Make it real" turns it back on.
- With the switch off: the role page (`pages/admin/permissions/RoleEditPage.tsx`) has no Save Changes and no Reset; `components/admin/permissions/RolePermissionsEditor.tsx` renders its checkboxes read-only and no Grant All or Revoke All; `components/admin/permissions/RoleActionsCard.tsx` (Clone Role, Delete Role) is not rendered; `PermissionGrid.tsx` is read-only.
- "New role" leaves the Overview (`pages/admin/permissions/PermissionManagementPage.tsx`). `/admin/permissions/roles/new` and `/roles/:roleId/clone` redirect to the Overview with a `<Navigate>` in `routes/adminRoutes.tsx`. `CreateRolePage.tsx` and `CloneRolePage.tsx` stay in the code.
- `/admin/rbac-test` is mounted only under `import.meta.env.DEV`, as `/admin/load-testing` already is. `pages/admin/RBACTestPage.tsx` stays in the code.
- `pageDirectory.ts`: the New, Clone and rbac-test entries say they are switched off; the role page entry says read-only.
- `routes/adminRoutes.tsx` is also being edited in worktree `myk9-2583` (admin idle preload, not yet a PR). Merge `origin/main` before opening and keep this diff to the three route entries.

**PR 2 (MYK9-2564): honest words and right numbers.**

- Above the list: "This list decides which buttons this role sees. What the role can do is set in the app's rules."
- A role with nothing ticked (Steward, Chairman) says its access comes from being named on a club or show, instead of an empty list and "0%".
- The Overview's intro drops "open one to change what it can do".
- Titles use the role's name as people read it (`lib/roleLabel.ts`): "Secretary", "Site Admin", "Check in". No heading ends in a blank or "undefined".
- "Assigned Users" uses the Overview's member count (`components/admin/permissions/rolesOverview.ts`), not `user_count`, which `getRole` never fills (`services/rbac/RoleManager.ts`). "Last Modified" is removed: no column records a permission change, and `created_at` is not one.
- An Inactive row on the Assignments tab offers no "Revoke Role" (`components/admin/permissions/RoleAssignmentsPanel.tsx`).
- The role page does not scroll sideways at 400px.
- Files: the above plus `RolePermissionsGroup.tsx` and the tests in `pages/admin/permissions/__tests__/` and `components/admin/permissions/__tests__/`.

PR 2 can start once PR 1 merges, since both edit `RoleEditPage.tsx`. `RoleEditPage.tsx` is at 483 lines: PR 2 moves the Summary tab into a sibling if it would grow.

## Do nothing, delete, or make it real

- **Do nothing.** The page keeps telling the owner he can change what a role does. He can blank parts of his own screens and think he took an ability away when the server still allows it. That is the worst kind of wrong for "I can drill down".
- **Delete the editor, New and Clone.** Cleaner, and less code. Rejected by the owner: hide built features, do not delete them (decision 1 and 3, "kept in the code").
- **Make it real.** Have the server read the list. About 320 access rules to rewrite before launch. Offered and not chosen.
- **Link instead.** Nothing to link to: no other page says what a role can do, and a written account was offered and not chosen (decision 2).

## Owner decisions (2026-11-28, in his words)

1. What the permission editor is at launch: **"Read-only for launch"**. New role, Clone, Save, Grant All and Revoke All are switched off and kept in the code.
2. What a read-only role page tells him: **"Honest label only"**. The list stays and says what it is; the wrong numbers are fixed.
3. The role debug page `/admin/rbac-test`: **"Yes, hide it"**. Development builds only, as `/admin/load-testing` already is.

Neither reverses his 2026-11-27 decision (MYK9-2440) that the database is the one source of permissions for the screens. A change to a role's list is made by a reviewed migration.

## Open questions

1. "Site Admin: 48 of 77" beside "Full system access" (finding 8). **Recommendation:** leave the list as it is and let PR 2's label explain it. A migration to tick all 77 changes which buttons he sees, which is a separate, reviewed change if he wants it.

## Phase 0: confirm on a throwaway role before removing anything

On a throwaway custom role and fixture accounts only, then delete the throwaway role:

- Untick a code the screens read (for example `show:create`) on the throwaway role, save, and sign in as a fixture holder of it: the server still accepts the action, and the matching control is hidden (findings 1 and 3). Put it back.
- Create Role with each template selects nothing (finding 4).
- "Revoke Role" on an Inactive row reports success and changes nothing (finding 11).
- The debug page's "Assign Role" for a global secretary grant is refused by `trg_enforce_club_id_for_scoped_roles`. Read the trigger; do not click it on a real account.

If any of these comes out differently, stop and record it on MYK9-2564 before PR 1.

## Testing phase

- **Unit.** With `roleEditing` off: the role page renders no checkbox that can change, no Save, Reset, Grant All, Revoke All, Clone or Delete. The New and Clone routes redirect to the Overview. The empty-role text, the label, Assigned Users equal to the Overview count, and no Revoke on an Inactive row.
- **Route.** A test that `/admin/rbac-test` is absent when `import.meta.env.DEV` is false.
- **SQL.** None needed: no server change. The existing `supabase/tests/myk9_1409_role_permission_rpcs_test.sql` keeps passing untouched.
- **Browser, after deploy.** A walk at 1440 and 400 wide over the Overview, a role page and Assignments, comparing page text before and after each click. Typing `/admin/permissions/roles/new` and `/admin/rbac-test` lands on the Overview or not found.
