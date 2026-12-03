/**
 * useCheckInMutation — Optimistic check-in status update via React Query.
 *
 * Uses optimistic UI updates on showDayDetails and entries caches. Staff flows
 * default to the narrow replicated writer. Exhibitor self check-in must opt into
 * `self-checkin-rpc` because direct `entries` UPDATE is manager-only under RLS;
 * the `self_checkin_entry` SECURITY DEFINER RPC preserves owner-scoped authority.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CheckInStatus } from '@myk9/core';
import { queryKeys } from '@/lib/queryClient';
import { ARMBAND_LABEL_ENTRIES_KEY } from '@/lib/labels/armbandLabelTypes';
import {
  updateReplicatedCheckInStatus,
  updateSelfCheckInStatus,
  type CheckInWriter,
  type ExpectedCheckIn,
} from '@/services/show-day/checkInStatus';
import { invalidateAccountTodayEntries } from '@/features/show-today/accountTodayEntriesKey';
import { useAuthContext } from '@/hooks/useAuthContext';
import type { ShowDayDetailRow } from '@/types/show-day-types';

interface CheckInMutationInput {
  entryId: string;
  newStatus: CheckInStatus;
  classId?: string | undefined;
  /** A Pull Undo's expectation (status, source, the Pull's version); the RPC refuses a stale one. */
  expected?: ExpectedCheckIn | undefined;
}

interface CheckInMutationContext {
  previousShowDay: [readonly unknown[], ShowDayDetailRow[] | undefined][];
  previousEntries: [readonly unknown[], unknown][];
  previousClassEntries: [readonly unknown[], unknown][];
}

export type { CheckInWriter };

interface UseCheckInMutationOptions {
  writer?: CheckInWriter | undefined;
}

async function updateCheckInStatus(
  { entryId, newStatus, expected }: CheckInMutationInput,
  writer: CheckInWriter
): Promise<number | undefined> {
  try {
    if (writer === 'self-checkin-rpc') {
      // The version this write produced: a Pull's Undo must carry it (MYK9-1911).
      return await updateSelfCheckInStatus(entryId, newStatus, expected);
    }

    await updateReplicatedCheckInStatus(entryId, newStatus);
    return undefined;
  } catch (error) {
    // This message is rendered verbatim to the exhibitor by CheckInStatusDialog,
    // so it stays plain English and non-blaming (PRODUCT.md: no technical error
    // messages, no sync anxiety). The original failure travels on `cause` for
    // logging rather than being concatenated into the visible copy.
    const friendly = new Error('We could not save your check-in. Please try again.');
    // Assigned rather than passed to the constructor: the `cause` option needs a
    // newer lib target than this project compiles against.
    (friendly as Error & { cause?: unknown }).cause = error;
    throw friendly;
  }
}

export function useCheckInMutation(options: UseCheckInMutationOptions = {}) {
  const queryClient = useQueryClient();
  const { user } = useAuthContext();
  const writer = options.writer ?? 'replicated';

  return useMutation<number | undefined, Error, CheckInMutationInput, CheckInMutationContext>({
    mutationFn: input => updateCheckInStatus(input, writer),
    // The staff writer is replicated (IndexedDB + queue): 'online' would pause it before the
    // write while offline and a reload would lose it. Self check-in is an RPC and must stay online.
    networkMode: writer === 'replicated' ? 'always' : 'online',

    onMutate: async ({ entryId, newStatus, classId }) => {
      // Cancel in-flight queries to avoid overwriting our optimistic update
      await Promise.all([
        queryClient.cancelQueries({ queryKey: ['show-day'] }),
        queryClient.cancelQueries({ queryKey: queryKeys.entries }),
      ]);

      // Snapshot showDayDetails cache for rollback
      const previousShowDay = queryClient.getQueriesData<ShowDayDetailRow[]>({
        queryKey: ['show-day', 'details'],
      });

      // Snapshot entries cache for rollback
      const previousEntries = queryClient.getQueriesData({
        queryKey: queryKeys.entries,
      });

      // Snapshot class entries cache for rollback
      const previousClassEntries = classId
        ? queryClient.getQueriesData({
            queryKey: ['classes', classId, 'entries'],
          })
        : [];

      // Optimistically update showDayDetails cache
      queryClient.setQueriesData<ShowDayDetailRow[]>({ queryKey: ['show-day', 'details'] }, old => {
        if (!old) return old;
        return old.map(row => (row.id === entryId ? { ...row, check_in_status: newStatus } : row));
      });

      // Update entries cache for non-show-day views
      queryClient.setQueriesData<Record<string, unknown>[]>(
        { queryKey: queryKeys.entries },
        old => {
          if (!old) return old;
          return old.map(row =>
            (row.id as string) === entryId ? { ...row, check_in_status: newStatus } : row
          );
        }
      );

      // Optimistically update class entries cache (used by ClassResultsTable)
      if (classId) {
        queryClient.setQueriesData<Record<string, unknown>[]>(
          { queryKey: ['classes', classId, 'entries'] },
          old => {
            if (!old) return old;
            return old.map(row =>
              (row.id as string) === entryId ? { ...row, check_in_status: newStatus } : row
            );
          }
        );
      }

      return { previousShowDay, previousEntries, previousClassEntries };
    },

    onError: (_err, _vars, context) => {
      // Roll back to previous cache state
      if (context?.previousShowDay) {
        for (const [key, data] of context.previousShowDay) {
          queryClient.setQueryData(key, data);
        }
      }
      if (context?.previousEntries) {
        for (const [key, data] of context.previousEntries) {
          queryClient.setQueryData(key, data);
        }
      }
      if (context?.previousClassEntries) {
        for (const [key, data] of context.previousClassEntries) {
          queryClient.setQueryData(key, data);
        }
      }
    },

    onSuccess: () => {
      // Self check-in is an RPC that never writes the entries replica, so every self
      // check-in surface refreshes the signed-in exhibitor's account-today cache here,
      // not by opting in at the call site (MYK9-1307).
      if (writer === 'self-checkin-rpc' && user?.id) {
        void invalidateAccountTodayEntries(queryClient, user.id);
      }
    },

    onSettled: (_data, _error, variables) => {
      // Refetch to get server truth
      queryClient.invalidateQueries({ queryKey: ['show-day'] });
      queryClient.invalidateQueries({ queryKey: queryKeys.entries });
      // MYK9-2684: a pull changes who gets an armband label, so a cached label read must not
      // print from the earlier status.
      queryClient.invalidateQueries({ queryKey: ARMBAND_LABEL_ENTRIES_KEY });
      // Also invalidate class entries (used by ClassResultsTable via useClassEntriesRaw)
      if (variables.classId) {
        queryClient.invalidateQueries({
          queryKey: ['classes', variables.classId, 'entries'],
        });
      }
    },
  });
}
