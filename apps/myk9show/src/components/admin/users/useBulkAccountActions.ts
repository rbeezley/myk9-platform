/**
 * Bulk Suspend / Reinstate, Send invitation and Restore for the admin roster's
 * floating bar. Each reuses the path the single-person action already takes:
 *
 * - Suspend / Reinstate: `useUpdateUserMutation` with `{ status }`, as the row
 *   menu does (UserTable/index.tsx), and never the admin's own account.
 * - Send invitation: `invokeAdminInvite`, shared with the person page.
 * - Restore: `restoreUser`, shared with the row menu and Deleted Items.
 *
 * The selection this hook receives is ids only (MYK9-835). `usersById` is the
 * live roster, used to decide which people each action is OFFERED for. It is
 * display only: the SERVER decides whether an action still applies, so a "Retry
 * failed" fired minutes later from a toast (after this bar has unmounted) simply
 * re-dispatches the failed ids and reports what the server did.
 *
 * - Send invitation passes `onlyIfNeverSignedIn`; `admin-invite-user` declines
 *   (no email) for anyone who has since signed in, and addresses the person's
 *   CURRENT row email, so a queued call never mails a stale address.
 * - Suspend / Reinstate write an absolute status, which the people trigger
 *   treats as a no-op when it already holds (`people_protect_status`).
 * - Restore: `restore_person` raises P0002 "Person not found or not deleted";
 *   that covers two different states, so it surfaces as an ordinary failure
 *   with the server's message rather than being guessed at.
 *
 * Runs go through `useBulkDispatch`, which reports one summary toast and offers
 * "Retry failed" for any person the action could not reach.
 */

import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useBulkDispatch } from '@/hooks/useBulkDispatch';
import { BulkItemSkippedError } from '@/hooks/bulkDispatch';
import { useUpdateUserMutation, type AdminUser } from '@/hooks/queries/useUsersQuery';
import { restoreUser } from '@/services/database/users';
import { queryKeys } from '@/lib/queryClient';
import { invokeAdminInvite } from '@/components/users/UserDetails/useSendUserInvitation';
import {
  accountTargets,
  nameOf,
  needsPasswordResetMessage,
  NEEDS_PASSWORD_RESET_REASON,
  type AccountAction,
} from './bulkAccountTargets';

export type { AccountAction as BulkAccountAction } from './bulkAccountTargets';

interface UseBulkAccountActionsOptions {
  selectedIds: string[];
  usersById: ReadonlyMap<string, AdminUser>;
  onClearSelection: () => void;
}

export function useBulkAccountActions({
  selectedIds,
  usersById,
  onClearSelection,
}: UseBulkAccountActionsOptions) {
  const { user, userWithRoles, hasPermission } = useAuthContext();
  const currentUserId = userWithRoles?.databaseUserId ?? user?.id;
  const canChangeStatus = hasPermission('admin:manage');

  const targets = useMemo(
    () => accountTargets(selectedIds, usersById, currentUserId),
    [selectedIds, usersById, currentUserId]
  );

  const queryClient = useQueryClient();
  const updateUser = useUpdateUserMutation();
  const dispatch = useBulkDispatch<string>({
    getLabel: id => nameOf(id, usersById),
  });
  // Suspend and Send invitation reach people outside this screen, so they confirm first.
  const [confirming, setConfirming] = useState<AccountAction | null>(null);

  const workers: Record<AccountAction, (id: string) => Promise<void>> = {
    suspend: async id => {
      await updateUser.mutateAsync({ id, updates: { status: 'suspended' } });
    },
    reinstate: async id => {
      await updateUser.mutateAsync({ id, updates: { status: 'active' } });
    },
    invite: async id => {
      const target = usersById.get(id);
      if (!target) throw new Error('This person is no longer on the roster.');
      const { data } = await invokeAdminInvite({
        personId: id,
        email: target.email,
        firstName: target.firstName,
        roleNames: (target.roles ?? []).map(String),
        onlyIfNeverSignedIn: true,
      });
      if (data?.outcome === 'skipped') {
        throw new BulkItemSkippedError('already signed in — not re-invited');
      }
      // She signed up herself and never confirmed: a link would wipe her password, so nothing
      // was sent. Counted on its own so the admin knows she needs a password reset.
      if (data?.outcome === 'use_password_reset') {
        throw new BulkItemSkippedError(NEEDS_PASSWORD_RESET_REASON);
      }
      // The same email went out moments ago and still works: nothing new was sent.
      if (data?.outcome === 'already_sent') {
        throw new BulkItemSkippedError('already sent recently, not sent again');
      }
      // The server read the person row itself (never the email captured at
      // dispatch) and it no longer exists: nothing was sent.
      if (data?.outcome === 'not_found') {
        throw new BulkItemSkippedError('no longer exists — not invited');
      }
    },
    restore: async id => {
      const { error } = await restoreUser(id);
      if (error) throw error;
    },
  };

  // Whatever the outcome — full success, partial, or every person failed — a
  // mutating action ends by CLEARING the selection, so a stale selection can
  // never offer the same action again on people it just changed (Codex P2,
  // round 3 on c839caa07).
  //
  // The roster refreshes whenever ANY person's change lands — in the first run
  // or in a later "Retry failed", which runs inside the dispatch after `run`
  // has returned (Codex P2 on c839caa07). Successes that land together share
  // one refresh instead of refetching the roster once per person.
  const refreshQueued = useRef(false);
  const scheduleRefresh = () => {
    if (refreshQueued.current) return;
    refreshQueued.current = true;
    setTimeout(() => {
      refreshQueued.current = false;
      void queryClient.invalidateQueries({ queryKey: queryKeys.users.all });
    }, 0);
  };
  const refreshing = (worker: (id: string) => Promise<void>) => async (id: string) => {
    try {
      await worker(id);
    } catch (error) {
      // A server-declined item means the roster this bar showed was stale.
      if (error instanceof BulkItemSkippedError) scheduleRefresh();
      throw error;
    }
    scheduleRefresh();
  };

  const run = async (action: AccountAction) => {
    const outcome = await dispatch.run(targets[action], refreshing(workers[action]));
    // null = a batch is already in flight; nothing ran, so change nothing.
    if (outcome === null) return;
    // The summary only counts them; say who, because each needs the admin to act.
    const needReset = (outcome.declined ?? [])
      .filter(d => d.reason === NEEDS_PASSWORD_RESET_REASON)
      .map(d => nameOf(d.item, usersById));
    if (needReset.length > 0)
      toast.info(needsPasswordResetMessage(needReset), { duration: 10_000 });
    setConfirming(null);
    onClearSelection();
  };

  return {
    targets,
    canChangeStatus,
    confirming,
    setConfirming,
    run,
    isBusy: dispatch.isBusy,
  };
}
