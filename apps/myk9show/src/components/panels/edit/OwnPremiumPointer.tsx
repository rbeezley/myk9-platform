import { Button } from '@/components/ui/button';

/**
 * MYK9-3654: a secretary looks for "our own premium" on the Premium tab, but the switch is on
 * Venue & policies with the other "This show uses…" switches. This takes her there rather than
 * adding a second copy of the switch.
 */
export function OwnPremiumPointer({ onGoToSwitch }: { onGoToSwitch: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2">
      <p className="text-sm">
        Making your own premium list? The switch for that is on Venue &amp; policies.
      </p>
      <Button type="button" variant="outline" size="touch" onClick={onGoToSwitch}>
        Show me the switch
      </Button>
    </div>
  );
}
