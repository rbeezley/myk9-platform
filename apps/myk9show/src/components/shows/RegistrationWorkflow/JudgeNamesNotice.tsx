import React, { useEffect, useRef, useState } from 'react';
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

interface JudgeNamesNoticeProps {
  unavailable: boolean;
  retrying: boolean;
  onRetry: () => void;
}

/** MYK9-3430: said once, so missing names are never read as "no judge". Entry stays open. */
export const JudgeNamesNotice: React.FC<JudgeNamesNoticeProps> = ({
  unavailable,
  retrying,
  onRetry,
}) => {
  const [retried, setRetried] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const recovered = retried && !unavailable;
  // The pressed button goes away with the problem. Catch the focus it drops, but never pull
  // someone back who has moved on (or scroll them there).
  useEffect(() => {
    if (recovered && document.activeElement === document.body) {
      box.current?.focus({ preventScroll: true });
    }
  }, [recovered]);

  if (!unavailable && !recovered) return null;
  return (
    <div ref={box} tabIndex={-1}>
      <Alert role="status">
        <Info className="h-4 w-4" />
        <AlertDescription className="flex flex-wrap items-center gap-3">
          {recovered ? (
            <span>Judge names are showing now.</span>
          ) : (
            <>
              <span>Judge names are unavailable right now.</span>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 aria-disabled:opacity-50"
                // Not `disabled`: that would drop the focus of the person who just pressed it.
                aria-disabled={retrying}
                // Named apart from the cart's own "Try again", which can be on screen too.
                aria-label={retrying ? undefined : 'Try again to load judge names'}
                onClick={
                  retrying
                    ? undefined
                    : () => {
                        setRetried(true);
                        onRetry();
                      }
                }
              >
                {retrying ? 'Retrying…' : 'Try again'}
              </Button>
            </>
          )}
        </AlertDescription>
      </Alert>
    </div>
  );
};
