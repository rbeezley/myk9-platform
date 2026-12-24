/**
 * MYK9-3075: the one page-level line about draw entries on My Shows. Each draw entry now sits in
 * its show's row (MYK9-3433 step 5, `DrawRequestLines`); this only says so when the read did not
 * finish for an exhibitor this device knows has requests, and offers Try again. Nothing otherwise.
 */

import { Button } from '@/components/ui/button';
import type { DrawRequestsState } from './useDrawRequests';

/** The state comes from the page, which also needs it, so the draw read runs once. */
export function DrawRequestsCard({ draw }: { draw: DrawRequestsState }) {
  if (!draw.unavailable) return null;
  return (
    <section
      data-testid="draw-requests-unavailable"
      aria-label="Your draw entries"
      className="space-y-2"
    >
      <h2 className="text-lg font-semibold text-foreground">Your draw entries</h2>
      <p className="text-sm text-muted-foreground" role="status">
        We could not load your draw entries. They are safe; this device just cannot reach them right
        now.
      </p>
      <div>
        <Button variant="outline" className="min-h-11" onClick={draw.retry}>
          Try again
        </Button>
      </div>
    </section>
  );
}
