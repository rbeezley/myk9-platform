/**
 * The class list's Up control, and the one way out of Ringside (MYK9-1500).
 *
 * Ringside mounts outside the app shell, so the Up chain (scoresheet -> entries
 * -> classes -> here) ends at the show page. The destination is PREDICTED from
 * the caller's roles and must mirror the show page's own admission -- see the
 * comment inside.
 */
import { useNavigate } from 'react-router-dom';
import { RingsideUpButton } from '@myk9/ui';
import { useShowManageGate } from '@/pages/ShowDetailsPage.viewer';

export function ClassListUpButton({
  showId,
  clubId,
}: {
  showId: string | undefined;
  clubId: string | undefined;
}) {
  const navigate = useNavigate();
  // The show page opens its management shell on `useShowManageGate(clubId)`, so
  // this reads that same gate: staff of THIS show's club (MYK9-2634). A
  // secretary of another club was predicted "Show" here and landed on the
  // exhibitor view; a club admin of another club still routes to ringside.
  const canUseShowDesk = useShowManageGate(clubId);
  // The show home (MYK9-957) is where the desk lives now.
  const label = canUseShowDesk ? 'Show' : 'Ringside';
  const target = canUseShowDesk && showId ? `/shows/${showId}` : '/at-show';

  return <RingsideUpButton label={label} onClick={() => navigate(target)} />;
}
