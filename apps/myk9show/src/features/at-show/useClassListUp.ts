/**
 * Where the class list's Up control goes (MYK9-1500), for the header button and
 * for the ringside menu's way back (MYK9-3807), so the two cannot disagree.
 *
 * Ringside mounts outside the app shell, so the Up chain (scoresheet -> entries
 * -> classes -> here) ends at the show page. The destination is PREDICTED from
 * the caller's roles and must mirror the show page's own admission.
 */
import { useShowManageGate } from '@/pages/ShowDetailsPage.viewer';

export interface ClassListUp {
  /** The parent's name: the show, or Ringside for anyone without the show desk. */
  label: 'Show' | 'Ringside';
  to: string;
}

export function useClassListUp(
  showId: string | undefined,
  clubId: string | undefined
): ClassListUp {
  // The show page opens its management shell on `useShowManageGate(clubId)`, so
  // this reads that same gate: staff of THIS show's club (MYK9-2634). A
  // secretary of another club was predicted "Show" here and landed on the
  // exhibitor view; a club admin of another club still routes to ringside.
  const canUseShowDesk = useShowManageGate(clubId);
  // The show home (MYK9-957) is where the desk lives now.
  return {
    label: canUseShowDesk ? 'Show' : 'Ringside',
    to: canUseShowDesk && showId ? `/shows/${showId}` : '/at-show',
  };
}
