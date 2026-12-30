/**
 * The class list's Up control, and the header's way out of Ringside (MYK9-1500).
 * The ringside menu offers the same destination (MYK9-3807).
 */
import { useNavigate } from 'react-router-dom';
import { RingsideUpButton } from '@myk9/ui';
import { useClassListUp } from './useClassListUp';

export function ClassListUpButton({
  showId,
  clubId,
}: {
  showId: string | undefined;
  clubId: string | undefined;
}) {
  const navigate = useNavigate();
  const { label, to } = useClassListUp(showId, clubId);

  return <RingsideUpButton label={label} onClick={() => navigate(to)} />;
}
