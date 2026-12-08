import { CalendarClock } from 'lucide-react';
import { ScheduledLifecycleEmailsPanel } from '@/features/lifecycle-emails';
import { Button } from '@/components/ui/button';
import { SlideOverPanel } from '@/components/panels/SlideOverPanel';

interface ScheduledEmailsSheetProps {
  showId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * MYK9-2863: the scheduled email settings live in a slide-out panel, opened from the delivery
 * page, so they stop taking up the room the delivery table needs. The same panel as before,
 * with the same switches; the `?section=scheduled` link and the `#scheduled-emails` recovery
 * link open it.
 *
 * It is the app's own SlideOverPanel, not a second kind of sheet: a batch review opens another
 * SlideOverPanel over it, and they share one open-panel stack, so Escape closes only the topmost.
 */
export function ScheduledEmailsSheet({ showId, open, onOpenChange }: ScheduledEmailsSheetProps) {
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        onClick={() => onOpenChange(true)}
      >
        <CalendarClock className="mr-2 h-4 w-4" aria-hidden="true" />
        Scheduled email settings
      </Button>
      <SlideOverPanel
        open={open}
        onClose={() => onOpenChange(false)}
        title="Scheduled email settings"
        subtitle="Choose which emails go out on their own for this show."
        size="md"
        portal
      >
        <ScheduledLifecycleEmailsPanel showId={showId} />
      </SlideOverPanel>
    </>
  );
}
