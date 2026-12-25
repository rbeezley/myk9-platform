import { useCallback, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useFastShowDetails } from '@/hooks/useFastShowDetails';
import { getShowStyle } from '@/features/registries';
import { saveShowDraftStyle } from '@/features/premium/showStylePersistence';
import { publishInfoQueryKey } from '@/features/premium/usePublishInfo';
import { resolveShowUses } from '@/features/show-workbench/showUses';
import { useShowStore } from '@/store/showStore';
import type { PremiumStyle } from '@/types/premium-types';
import { useShowScentWork } from './useShowScentWork';
import { StyleRow } from './StyleRow';
import { setSavedStyle, useSavedStyle } from './savedStyle';

/** The saved show's style row: it saves at once, so exhibitors' copy is named beside it. */
export function ShowStyleControl({ showId }: { showId: string }) {
  const { show } = useFastShowDetails(showId);
  const { user } = useAuthContext();
  const queryClient = useQueryClient();
  const saved = useSavedStyle(showId);
  const rowStyle = show ? getShowStyle(show) : undefined;

  useEffect(() => {
    if (saved && saved === rowStyle) setSavedStyle(showId, undefined);
  }, [saved, rowStyle, showId]);

  const save = useCallback(
    async (style: PremiumStyle) => {
      if (!show) return;
      await saveShowDraftStyle({ show, style, ownerId: user?.id ?? '' });
      setSavedStyle(showId, style);
      await queryClient.invalidateQueries({ queryKey: publishInfoQueryKey(showId) });
    },
    [show, showId, user?.id, queryClient]
  );

  const scentWork = useShowScentWork(showId);
  // The cached show lags a local "own premium" switch until sync (see useShowWithLiveUses).
  const liveOwnPremium = useShowStore(
    state => state.shows.find(candidate => candidate.id === showId)?.publishesOwnPremium
  );

  if (!show || !rowStyle) return null;

  return (
    <StyleRow
      // An open picker, its choice and its error belong to one show.
      key={showId}
      picker={{
        showId,
        showName: show.name,
        value: saved ?? rowStyle,
        published:
          show.experienceIsPublished && show.experiencePublishedStyle
            ? getShowStyle({ style: show.experiencePublishedStyle })
            : null,
        scentWork,
        ownPremium: liveOwnPremium ?? resolveShowUses(show).publishesOwnPremium,
        mode: 'save',
        onChoose: save,
      }}
    />
  );
}
