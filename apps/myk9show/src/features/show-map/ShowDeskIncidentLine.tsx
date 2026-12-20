import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';

import type { ShowAttention } from './showAttention';

/**
 * MYK9-3285: the one Show Desk line that survives the move to Needs Attention. The tab count says
 * how much is outstanding, so the "N things need attention" summary is gone (owner, 2026-12-20);
 * an incident report that needs follow-up stays loud here, because it cannot wait for a tab visit.
 * Class blockers stay on their class.
 */
export function ShowDeskIncidentLine({ attention }: { attention: ShowAttention }) {
  const incident = attention.items.find(item => item.id === 'incidents-follow-up');
  if (!incident || incident.destination?.kind !== 'href') return null;
  return (
    <p className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 text-sm" role="status">
      <AlertTriangle className="h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
      <span className="font-semibold">{incident.label}.</span>
      <Link
        to={incident.destination.href}
        className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
      >
        Open {incident.destinationName ?? 'Incident log'}
      </Link>
    </p>
  );
}
