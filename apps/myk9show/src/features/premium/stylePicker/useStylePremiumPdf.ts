import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PremiumStyle } from '@/types/premium-types';
import { fetchPremiumFacts } from '@/features/premium/fetchPremium';
import { keepPublishedContent } from '@/features/premium/keepPublishedContent';
import { fetchPublishedExperienceContent } from '@/features/experience/usePublishedExperienceContent';

/** This show's premium list rendered in any style, on this device. Nothing is stored. */
export function useStylePremiumPdf(showId: string, style: PremiumStyle, enabled: boolean) {
  const facts = useQuery({
    queryKey: ['shows', showId, 'premium-facts', 'style-picker'],
    queryFn: async () => {
      const [fresh, published] = await Promise.all([
        fetchPremiumFacts(showId),
        fetchPublishedExperienceContent(showId),
      ]);
      return keepPublishedContent(fresh, published, fresh.style);
    },
    enabled,
    staleTime: 60_000,
    placeholderData: () => undefined,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const [result, setResult] = useState<{ key: string; url: string | null }>({
    key: '',
    url: null,
  });
  const key = `${showId}:${style}:${facts.dataUpdatedAt}`;

  useEffect(() => {
    const premium = facts.data;
    if (!enabled || !premium) return undefined;
    let cancelled = false;
    let url: string | null = null;
    void (async () => {
      try {
        const { renderPremiumPdf } = await import('@/features/premium/publishPremium');
        const blob = await renderPremiumPdf(showId, { ...premium, style }, false);
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setResult({ key, url });
      } catch (error) {
        console.error('[style-picker] premium preview failed', { showId, style, error });
        if (!cancelled) setResult({ key, url: null });
      }
    })();
    return () => {
      cancelled = true;
      if (url) {
        URL.revokeObjectURL(url);
        // A revoked address must not stay on screen (for one, after going offline).
        setResult({ key: '', url: null });
      }
    };
  }, [enabled, facts.data, key, showId, style]);

  const settled = result.key === key;
  return {
    url: settled ? result.url : null,
    failed: facts.isError || (settled && result.url === null),
  };
}
