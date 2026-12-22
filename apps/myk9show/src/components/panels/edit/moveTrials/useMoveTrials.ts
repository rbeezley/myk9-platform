/** MYK9-3282: state of the move-all-trials view inside Edit Show. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import {
  callMoveShowTrialDays,
  hasUnsentChanges,
  refreshAfterMove,
  type MoveTrialsResult,
} from './moveTrialsApi';
import { OFFLINE_NOTICE, UNSENT_NOTICE, type Notice } from './moveTrialsText';

export function useMoveTrials(showId: string) {
  const [isOpen, setIsOpen] = useState(false);
  const [day, setDay] = useState<Date | undefined>(undefined);
  const [shiftEntryWindow, setShiftEntryWindow] = useState(false);
  const [moved, setMoved] = useState<MoveTrialsResult | null>(null);
  const [unsent, setUnsent] = useState(false);
  const isOnline = useIsOnline();
  const queryClient = useQueryClient();
  const newFirstDay = day ? format(day, 'yyyy-MM-dd') : '';
  const request = { showId, newFirstDay, shiftEntryWindow };

  const preview = useQuery({
    queryKey: ['shows', showId, 'move-trials', newFirstDay, shiftEntryWindow],
    queryFn: () => callMoveShowTrialDays(request),
    enabled: isOpen && !!newFirstDay && isOnline && !moved,
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });

  const apply = useMutation({
    mutationFn: async (fingerprint: string): Promise<MoveTrialsResult | null> => {
      if (await hasUnsentChanges()) return null;
      return callMoveShowTrialDays(request, fingerprint);
    },
    onSuccess: async result => {
      setUnsent(result === null);
      if (!result) return;
      if (!result.applied) {
        // Something changed since the preview and now blocks: show it.
        await preview.refetch();
        return;
      }
      await refreshAfterMove(showId);
      setMoved(result);
      // Not the preview: asking again about the day the show now starts would only answer "same day".
      void queryClient.invalidateQueries({
        queryKey: ['shows'],
        predicate: query => query.queryKey[2] !== 'move-trials',
      });
    },
    onError: () => void preview.refetch(),
  });

  const reset = () => {
    setDay(undefined);
    setShiftEntryWindow(false);
    setMoved(null);
    setUnsent(false);
    apply.reset();
  };

  const offlineNotice: Notice | null = isOnline ? null : OFFLINE_NOTICE;

  return {
    isOpen,
    open: () => {
      reset();
      setIsOpen(true);
    },
    close: () => {
      reset();
      setIsOpen(false);
    },
    day,
    setDay: (next: Date | undefined) => {
      setUnsent(false);
      apply.reset();
      setDay(next);
    },
    shiftEntryWindow,
    setShiftEntryWindow: (next: boolean) => {
      setUnsent(false);
      apply.reset();
      setShiftEntryWindow(next);
    },
    preview: preview.data,
    isChecking: preview.isFetching,
    notice: offlineNotice ?? (unsent ? UNSENT_NOTICE : null),
    errorMessage: (apply.error ?? preview.error)?.message,
    isMoving: apply.isPending,
    canMove:
      isOnline &&
      !!preview.data &&
      !preview.isFetching &&
      !apply.isPending &&
      preview.data.blockers.length === 0,
    move: () => {
      if (preview.data) apply.mutate(preview.data.fingerprint);
    },
    moved,
  };
}

export type MoveTrials = ReturnType<typeof useMoveTrials>;
