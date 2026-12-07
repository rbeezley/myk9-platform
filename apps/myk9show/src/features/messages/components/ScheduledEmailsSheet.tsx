import { CalendarClock } from 'lucide-react';
import { ScheduledLifecycleEmailsPanel } from '@/features/lifecycle-emails';
import { Button } from '@/components/ui/button';
import { openOverlayCount } from '@/lib/overlayStack';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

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
      <Sheet
        open={open}
        // A batch review opens its own slide-out over this one. Escape belongs to that
        // panel alone; closing this sheet underneath would drop the unsaved email edits.
        onOpenChange={next => {
          if (!next && openOverlayCount() > 0) return;
          onOpenChange(next);
        }}
      >
        <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-lg">
          <SheetHeader className="px-4 pt-6">
            <SheetTitle>Scheduled email settings</SheetTitle>
            <SheetDescription>
              Choose which emails go out on their own for this show.
            </SheetDescription>
          </SheetHeader>
          <ScheduledLifecycleEmailsPanel showId={showId} />
        </SheetContent>
      </Sheet>
    </>
  );
}
