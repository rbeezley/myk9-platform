import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import {
  addPendingFlip,
  retireFlipOrders,
  scoreSignature,
} from '@/features/placements/localPlacementStore';
import { withPlacementLock } from '@/features/placements/placementLock';
import { currentAuthUserId } from '@/features/placements/placementOwner';
import { recordCoinFlips } from '@/features/show-map/classTiesMutations';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { invalidatePlacementReaders } from '@/features/placements/invalidatePlacementReaders';
import { errorHelpAction } from '@/utils/errorHelp';
import { getUserFriendlyError, mappedErrorMessage } from '@/utils/errorMessages';

/** What the secretary is told when a flip is kept on this laptop (MYK9-3130). */
export const COIN_FLIP_KEPT_MESSAGE =
  'Coin flip saved on this laptop. It is sent when you reconnect.';

interface CoinFlipInput {
  classId: string;
  trialId: string;
  className: string;
  /** Each group's entry ids, the dog that won the flip first. */
  orders: readonly (readonly string[])[];
  /** The scores each tied dog has now, kept with a flip recorded offline. */
  scores: Readonly<Record<string, ReturnType<typeof scoreSignature>>>;
  /** Per group, the recorded order on show when the dialog opened; null for an unflipped tie. */
  baselines?: readonly (readonly string[] | null)[];
  online: boolean;
}

/**
 * MYK9-1473: save the coin flip for a class's tied dogs. Online it is never queued
 * (`networkMode: 'always'`, no retry): the server judges the flip against the scores as they are
 * now, so a replayed one could order dogs that are no longer tied. The server re-ranks the class,
 * so this device pulls the show's entries and the class again afterwards, whether or not every
 * group saved; the tie groups are derived from those replicated entries.
 *
 * MYK9-3130: with no connection the flip is kept on this laptop, shown in the placements at once,
 * and sent after the scores it was judged against (`reconcileLocalPlacements`). It is voided if
 * any of those scores changes first.
 */
export function useRecordCoinFlip(showId: string) {
  const sync = useOptionalReplicationSyncActions();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: async (input: CoinFlipInput): Promise<'sent' | 'kept'> => {
      if (!input.online) {
        const userId = await currentAuthUserId();
        const result = addPendingFlip(
          showId,
          {
            classId: input.classId,
            trialId: input.trialId,
            className: input.className,
            orders: input.orders.map((entryIds, index) => ({
              entryIds: [...entryIds],
              scores: Object.fromEntries(entryIds.map(id => [id, input.scores[id] ?? ''])),
              baseline: input.baselines?.[index] ? [...input.baselines[index]] : null,
            })),
          },
          userId
        );
        if (result === 'no-account') {
          throw Object.assign(new Error('No signed-in account'), { code: 'PLACEMENTS_NO_ACCOUNT' });
        }
        if (result === 'not-yours') {
          throw Object.assign(new Error('Another account has unsent placements'), {
            code: 'PLACEMENTS_OTHER_ACCOUNT',
          });
        }
        if (result === 'not-kept') {
          throw Object.assign(new Error('The coin flip could not be kept on this laptop'), {
            code: 'PLACEMENTS_NOT_KEPT',
          });
        }
        invalidatePlacementReaders(queryClient, showId);
        return 'kept';
      }
      await withPlacementLock(showId, async () => {
        let retireFailed = false;
        const staleFlip = (cause?: unknown) =>
          Object.assign(new Error('An older coin flip could not be cleared'), {
            code: 'PLACEMENTS_STALE_FLIP',
            cause,
          });
        const partlySaved = (cause: unknown) =>
          Object.assign(new Error('Coin flip partly saved'), {
            code: 'PLACEMENTS_PARTLY_SAVED',
            cause,
          });
        try {
          // The server now holds each saved order; an older one queued offline must never
          // replay over it, even when a later group is refused.
          await recordCoinFlips({
            classId: input.classId,
            orders: input.orders,
            onGroupSaved: order => {
              if (!retireFlipOrders(showId, input.classId, [order])) retireFailed = true;
            },
          });
        } catch (error) {
          // A refusal of a later group must not hide that an earlier cleanup failed.
          throw retireFailed ? partlySaved(error) : error;
        } finally {
          invalidatePlacementReaders(queryClient, showId);
        }
        if (retireFailed) throw staleFlip();
      });
      return 'sent';
    },
    onSuccess: outcome =>
      toast.success(outcome === 'kept' ? COIN_FLIP_KEPT_MESSAGE : 'Coin flip saved'),
    onError: error =>
      toast.error(
        mappedErrorMessage(error) ??
          getUserFriendlyError(error, 'The coin flip could not be saved. Try again.'),
        { action: errorHelpAction(error) }
      ),
    onSettled: (_data, _error, input) => {
      if (!input.online) return;
      void sync?.triggerSync([
        { name: 'entries', scopeId: showId },
        { name: 'classes', scopeId: input.trialId },
      ]);
    },
  });
  return { save: mutation.mutateAsync, isPending: mutation.isPending };
}
