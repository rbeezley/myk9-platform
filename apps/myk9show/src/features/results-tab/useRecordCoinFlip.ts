import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { invalidatePlacementReaders } from '@/features/placements/invalidatePlacementReaders';
import type { CoinFlip } from '@/features/placements/queuedCoinFlips';
import { saveCoinFlips } from '@/features/placements/saveCoinFlips';
import { useOptionalReplicationSyncActions } from '@/hooks/useOptionalReplicationSyncActions';
import { errorHelpAction } from '@/utils/errorHelp';
import { getUserFriendlyError, mappedErrorMessage } from '@/utils/errorMessages';

/**
 * MYK9-1473: save the coin flip for a class's tied dogs. With no connection, or while the class
 * still has unsent scores, it is saved on this device and sent after them (MYK9-3163)
 * (`networkMode: 'always'` so it runs offline; no retry, the queue does that). The server re-ranks
 * the class, so this device pulls the show's entries and the class again afterwards, whether or not
 * every group saved; the tie groups are derived from those replicated entries.
 */
export function useRecordCoinFlip(showId: string) {
  const sync = useOptionalReplicationSyncActions();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    mutationFn: (input: { classId: string; trialId: string; flips: readonly CoinFlip[] }) =>
      saveCoinFlips({ showId, classId: input.classId, flips: input.flips }),
    onSuccess: saved =>
      toast.success(
        saved === 'saved'
          ? 'Coin flip saved'
          : 'Coin flip saved on this device. It sends when you reconnect.'
      ),
    onError: error =>
      toast.error(
        mappedErrorMessage(error) ??
          getUserFriendlyError(error, 'The coin flip could not be saved. Try again.'),
        { action: errorHelpAction(error) }
      ),
    onSettled: (_data, _error, input) => {
      // A queued flip changes nothing replicated, so the readers are told to read again.
      invalidatePlacementReaders(queryClient, showId);
      void sync?.triggerSync([
        { name: 'entries', scopeId: showId },
        { name: 'classes', scopeId: input.trialId },
      ]);
    },
  });
  return { save: mutation.mutateAsync, isPending: mutation.isPending };
}
