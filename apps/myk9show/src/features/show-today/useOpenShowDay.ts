import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Opens /at-show for a show, auto-favoriting today's dogs first. Shared by the Home banner and
 * the My Shows card so both entry points behave identically.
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
      navigate(`/at-show/${showId}`);
    },
    [navigate, preFavoriteShow]
  );
}
