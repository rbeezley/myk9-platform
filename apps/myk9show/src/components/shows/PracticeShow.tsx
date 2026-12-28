/** MYK9-3675: what a practice club's show says about itself. */

import { Badge } from '@/components/ui/badge';
import { PRACTICE_SHOW_EXPLANATION, PRACTICE_SHOW_LABEL } from './practiceShowCopy';
import type { Show } from '@/types/show-types';

export function PracticeShowBadge({ show }: { show: Pick<Show, 'isPractice'> }) {
  if (!show.isPractice) return null;
  return (
    <Badge variant="outline" className="whitespace-nowrap text-xs">
      {PRACTICE_SHOW_LABEL}
    </Badge>
  );
}

export function PracticeShowNotice({
  show,
}: {
  show: Pick<Show, 'isPractice'> | null | undefined;
}) {
  if (!show?.isPractice) return null;
  return (
    <div
      role="note"
      aria-label={PRACTICE_SHOW_LABEL}
      className="border-b border-border bg-muted px-4 py-3 text-sm text-foreground sm:px-6"
    >
      <span className="font-semibold">{PRACTICE_SHOW_LABEL}.</span> {PRACTICE_SHOW_EXPLANATION}
    </div>
  );
}
