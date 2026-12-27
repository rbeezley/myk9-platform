/** MYK9-3282: state of the move-all-trials view inside Edit Show. */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { drawStateKey } from '@/components/shows/drawState';
import { waitListSettingsKey } from '@/components/shows/useWaitListSwitch';
import { dayOfEntrySettingsQueryOptions } from '@/components/shows/useDayOfEntrySettings';
import {
  callMoveShowTrialDays,
  hasUnsentChanges,
  refreshAfterMove,
  type MoveTrialsRequest,
  type MoveTrialsResult,
} from './moveTrialsApi';
import { OFFLINE_NOTICE, UNSENT_NOTICE, type Notice } from './moveTrialsText';

const STANDING_BLOCKERS = ['trial_started', 'show_closed'];

export function useMoveTrials(showId: string, startOpen = false) {
  const [isOpen, setIsOpen] = useState(startOpen);
  const [day, setDay] = useState<Date | undefined>(undefined);
  const [shiftEntryWindow, setShiftEntryWindow] = useState(false);
  const [moved, setMoved] = useState<(MoveTrialsResult & { entriesMoved: boolean }) | null>(null);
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
    // Never stand one day's preview in for another, or for none (the client default keeps it).
    placeholderData: (): MoveTrialsResult | undefined => undefined,
  });

  // What stops any move (a started trial, a closed show) is said on opening, before a day is
  // picked. The server answers those whichever day it is asked about, so it is asked about today.
  const opening = useQuery({
    queryKey: ['shows', showId, 'move-trials', 'opening'],
    queryFn: () =>
      callMoveShowTrialDays({
        showId,
        newFirstDay: format(new Date(), 'yyyy-MM-dd'),
        shiftEntryWindow: false,
      }),
    enabled: isOpen && isOnline && !moved,
    gcTime: 0,
    staleTime: 0,
    retry: false,
    placeholderData: (): MoveTrialsResult | undefined => undefined,
  });

  const apply = useMutation({
    mutationFn: async (input: {
      request: MoveTrialsRequest;
      fingerprint: string;
    }): Promise<MoveTrialsResult | null> => {
      if (await hasUnsentChanges()) return null;
      return callMoveShowTrialDays(input.request, input.fingerprint);
    },
    onSuccess: async (result, input) => {
      setUnsent(result === null);
      if (!result) return;
      if (!result.applied) {
        // Something changed since the preview and now blocks: show it.
        await preview.refetch();
        return;
      }
      await refreshAfterMove(showId);
      setMoved({ ...result, entriesMoved: input.request.shiftEntryWindow });
      for (const queryKey of [
        waitListSettingsKey(showId),
        drawStateKey(showId),
        dayOfEntrySettingsQueryOptions(showId).queryKey,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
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
    /** The preview's blockers; before there is one, those that no day would lift. */
    blockers:
      preview.data?.blockers ??
      opening.data?.blockers.filter(blocker => STANDING_BLOCKERS.includes(blocker.code)) ??
      [],
    blockerContext: preview.data ?? opening.data,
    isChecking: preview.isFetching,
    notice: offlineNotice ?? (unsent ? UNSENT_NOTICE : null),
    errorMessage: (apply.error ?? preview.error)?.message,
    isMoving: apply.isPending,
    canMove:
      isOnline &&
      !!newFirstDay &&
      !!preview.data &&
      !preview.isFetching &&
      !apply.isPending &&
      preview.data.blockers.length === 0,
    move: () => {
      if (preview.data) apply.mutate({ request, fingerprint: preview.data.fingerprint });
    },
    moved,
  };
}

export type MoveTrials = ReturnType<typeof useMoveTrials>;
