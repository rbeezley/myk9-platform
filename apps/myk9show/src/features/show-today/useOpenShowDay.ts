import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Opens "Your dogs today" for a show, auto-favoriting today's dogs first. Shared by the Home banner
 * and the My Shows card so both entry points behave identically.
 *
 * `view=mine` is explicit because both cards name the viewer's own dog, and staff would otherwise
 * land on the class list (MYK9-3345). The plain `/at-show/:showId` keeps that default.
 */
export function useOpenShowDay(preFavoriteShow: (showId: string) => Promise<boolean>) {
  const navigate = useNavigate();
  return useCallback(
    async (showId: string) => {
      try {
        await preFavoriteShow(showId);
      } catch {
        // Route anyway; /at-show mount makes the same pre-favorite attempt.
      }
      navigate(`/at-show/${showId}?view=mine`);
    },
    [navigate, preFavoriteShow]
  );
}
