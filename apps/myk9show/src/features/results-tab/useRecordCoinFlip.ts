import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { addPendingFlip, scoreSignature } from '@/features/placements/localPlacementStore';
import { currentAuthUserId } from '@/features/placements/placementOwner';
import { recordCoinFlips } from '@/features/show-map/classTiesMutations';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { queryKeys } from '@/lib/queryClient';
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
        addPendingFlip(
          showId,
          {
            classId: input.classId,
            trialId: input.trialId,
            className: input.className,
            orders: input.orders.map(entryIds => ({
              entryIds: [...entryIds],
              scores: Object.fromEntries(entryIds.map(id => [id, input.scores[id] ?? ''])),
            })),
          },
          userId
        );
        await queryClient.invalidateQueries({ queryKey: queryKeys.showEntries(showId) });
        return 'kept';
      }
      await recordCoinFlips({ classId: input.classId, orders: input.orders });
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
