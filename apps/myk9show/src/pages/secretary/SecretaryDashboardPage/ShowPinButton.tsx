import { Pin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface ShowPin {
  pinned: boolean;
  /** Both pin slots are taken. */
  full: boolean;
  onToggle: () => void;
}

/** The visible line that says why a third Pin is off (drawn by the Home page). */
export const PIN_LIMIT_NOTE_ID = 'pin-limit-note';

/**
 * Pins this show to the sidebar, the manual override of the automatic pick (MYK9-1490). Two
 * slots, and a pin is never replaced for the viewer: with both taken the other pins are off
 * until one is pressed again to unpin (MYK9-3561).
 *
 * The visible word carries the state ("Pin" / "Pinned"), so the name says what a press does
 * rather than adding aria-pressed, which would announce the state twice.
 */
export function ShowPinButton({ showName, pin }: { showName: string; pin: ShowPin }) {
  const off = pin.full && !pin.pinned;
  return (
    <Button
      type="button"
      variant="ghost"
      size="touch"
      onClick={pin.onToggle}
      disabled={off}
      aria-describedby={off ? PIN_LIMIT_NOTE_ID : undefined}
      // Starts with the visible word (WCAG 2.5.3, label in name).
      aria-label={
        pin.pinned
          ? // Not "in your sidebar": today's show can take a second pin's place for the day.
            `Pinned: ${showName}. Unpin`
          : `Pin ${showName} to your sidebar`
      }
      className={cn('shrink-0 gap-1.5', pin.pinned ? 'text-primary' : 'text-muted-foreground')}
    >
      <Pin className={cn('h-4 w-4', pin.pinned && 'fill-current')} aria-hidden="true" />
      <span>{pin.pinned ? 'Pinned' : 'Pin'}</span>
    </Button>
  );
}
