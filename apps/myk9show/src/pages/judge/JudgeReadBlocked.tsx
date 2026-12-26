import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface JudgeReadBlockedProps {
  title: string;
  body: string;
  /** A retry is in flight. */
  retrying: boolean;
  /** Left out when pressing could do nothing (no connection). */
  retry?: (() => void) | undefined;
}

/** Stands in for the judge home when there are no assignments it can truthfully show. */
export function JudgeReadBlocked({ title, body, retrying, retry }: JudgeReadBlockedProps) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center py-16 text-center">
      <AlertCircle className="mb-4 h-12 w-12 text-warning" />
      <h3 className="mb-2 text-lg font-semibold text-foreground">{title}</h3>
      <p className="mb-6 max-w-sm text-muted-foreground">{body}</p>
      {retry && (
        // aria-disabled, not disabled: a disabled button drops keyboard focus.
        <Button
          variant="outline"
          className="min-h-11"
          aria-disabled={retrying}
          onClick={() => {
            if (!retrying) retry();
          }}
        >
          {retrying ? 'Trying again…' : 'Try again'}
        </Button>
      )}
    </div>
  );
}
