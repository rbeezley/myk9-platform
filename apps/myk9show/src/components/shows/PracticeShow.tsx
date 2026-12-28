/** MYK9-3675: what a practice club's show says about itself. */

import { Badge } from '@/components/ui/badge';
import { PRACTICE_SHOW_EXPLANATION, PRACTICE_SHOW_LABEL } from './practiceShowCopy';
import type { Show } from '@/types/show-types';

/** The one amber pill, on cards, the table, My Shows and the page banner alike. */
function PracticePill() {
  return (
    <Badge
      variant="outline"
      className="whitespace-nowrap border-transparent bg-warning px-3 py-1 text-xs font-bold text-warning-foreground"
    >
      {PRACTICE_SHOW_LABEL}
    </Badge>
  );
}

export function PracticeShowBadge({ show }: { show: Pick<Show, 'isPractice'> }) {
  return show.isPractice ? <PracticePill /> : null;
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
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-y-2 border-warning bg-warning/15 px-4 py-3 text-sm font-medium text-foreground sm:px-6"
    >
      <PracticePill />
      <span className="min-w-0">{PRACTICE_SHOW_EXPLANATION}</span>
    </div>
  );
}
