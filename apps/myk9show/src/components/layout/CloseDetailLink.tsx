import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Router state that says the viewer closed the record, so a list that opens one by default leaves it closed. */
export const CLOSED_DETAIL_STATE = { closedDetail: true } as const;

/** Closes the open record in a master-detail pane by going back to the bare list route. */
export function CloseDetailLink({ to, label }: { to: string; label: string }) {
  return (
    <Button asChild variant="ghost" size="icon" className="min-h-11 min-w-11">
      <Link to={to} state={CLOSED_DETAIL_STATE} aria-label={label}>
        <X className="h-4 w-4" aria-hidden="true" />
      </Link>
    </Button>
  );
}
