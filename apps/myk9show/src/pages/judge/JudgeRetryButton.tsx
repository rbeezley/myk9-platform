import { Button } from '@/components/ui/button';

/**
 * Try again on the judge pages. `aria-disabled`, not `disabled`: a disabled button drops
 * keyboard focus. The shared button only styles `disabled:`, so the busy look is here.
 */
export function JudgeRetryButton({
  retrying,
  onRetry,
}: {
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <Button
      variant="outline"
      className="min-h-11 aria-disabled:cursor-default aria-disabled:opacity-50 aria-disabled:hover:translate-y-0"
      aria-disabled={retrying}
      onClick={() => {
        if (!retrying) onRetry();
      }}
    >
      {retrying ? 'Trying again…' : 'Try again'}
    </Button>
  );
}
