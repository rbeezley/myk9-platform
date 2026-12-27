# Secretary task board (MYK9-3650)

> **Status:** Active

Turns the home page's personal task list into a three-column board (Pending, In progress,
Completed). Owner request and approved mockup: MYK9-3650.

## Step one (this change)

- `secretary_tasks` gains the `in_progress` status, `completed_at` (set by trigger) and
  `list_task_assignees(club_ids)`, a `SECURITY DEFINER` list of each managed club's secretaries
  and admins.
- The board shows every task the person may see, with a show filter, search, and assigning.
- Drag by the grip or use Move (bottom sheet on phones).
- Completed tasks older than 14 days fold away.
- The List/Timeline switch and Open/All views are removed.

## Follow-ups

- MYK9-3651: assign tasks to a show's chair.
- Later: volunteers without an account.

## Testing

- Behavioral SQL: `supabase/tests/myk9_3650_task_board_test.sql` (trigger and who can list whom).
- Component and model tests under `SecretaryDashboardPage/__tests__/`.
- Walked on the local stack as a secretary, desktop and 390px.

## Rollout

Push the migration before deploying the front end: the board calls the new function and writes
the new status.
