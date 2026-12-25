import { useMemo } from 'react';
import { useShowsQuery } from '@/hooks/queries/useShowsDatabase';
import { resolvePremiumStyle, type PremiumStyle } from '@/types/premium-types';
import type { Show } from '@/types/show-types';

/** The style of the club's most recently published show, which a new show starts from. */
export function lastPublishedStyle(shows: readonly Show[], clubId: string): PremiumStyle | null {
  let latest: Show | null = null;
  for (const show of shows) {
    if (show.clubId !== clubId || !show.experiencePublishedStyle || !show.experiencePublishedAt) {
      continue;
    }
    if (!latest || show.experiencePublishedAt > (latest.experiencePublishedAt ?? '')) latest = show;
  }
  return latest ? resolvePremiumStyle(latest.experiencePublishedStyle) : null;
}

/** `undefined` until the club's shows are read, `null` when it has published none. */
export function useLastPublishedStyle(
  clubId: string,
  enabled: boolean
): PremiumStyle | null | undefined {
  const { data: shows } = useShowsQuery({ enabled: enabled && Boolean(clubId) });
  return useMemo(
    () => (enabled && clubId && shows ? lastPublishedStyle(shows, clubId) : undefined),
    [enabled, clubId, shows]
  );
}
