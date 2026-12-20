import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';

import { cn } from '@/lib/utils';

import type { ShowAttention } from './showAttention';

/** `/shows/:id/attention`, the Needs Attention tab. */
export function getShowAttentionHref(showId: string): string {
  return `/shows/${encodeURIComponent(showId)}/attention`;
}

/**
 * MYK9-3254: Show Desk's one line about what is outstanding. The list, and each fix, live on the
 * Needs Attention tab, so this only says how many and opens it. Red when something blocks the
 * show or an incident needs follow-up; grey otherwise. Nothing is drawn when nothing is waiting
 * and every check ran, so a calm desk stays calm.
 */
export function ShowDeskAttentionLink({
  showId,
  attention,
}: {
  showId: string;
  attention: ShowAttention;
}) {
  if (attention.count === 0 && !attention.incomplete) return null;
  const loud = attention.blockerCount > 0 || attention.urgentIncidents > 0;
  const text =
    attention.count === 0
      ? 'Some checks could not run, so there may be work waiting.'
      : `${attention.count}${attention.incomplete ? '+' : ''} ${
          attention.count === 1 && !attention.incomplete ? 'thing needs' : 'things need'
        } attention across the show.`;
  return (
    <p className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      <AlertTriangle
        className={cn('h-4 w-4 shrink-0', loud ? 'text-destructive' : 'text-muted-foreground')}
        aria-hidden="true"
      />
      <span className="font-semibold">{text}</span>
      <Link
        to={getShowAttentionHref(showId)}
        className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline"
      >
        Open Needs Attention
      </Link>
    </p>
  );
}
