import React from 'react';
import { Info } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

/** MYK9-3430: said once, so missing names are never read as "no judge". Entry stays open. */
export const JudgeNamesNotice: React.FC<{ retrying: boolean; onRetry: () => void }> = ({
  retrying,
  onRetry,
}) => (
  <Alert role="status">
    <Info className="h-4 w-4" />
    <AlertDescription className="flex flex-wrap items-center gap-3">
      <span>Judge names are unavailable right now.</span>
      <Button
        type="button"
        variant="outline"
        className="min-h-11 aria-disabled:opacity-50"
        // Not `disabled`: that would drop the focus of the person who just pressed it.
        aria-disabled={retrying}
        onClick={retrying ? undefined : onRetry}
      >
        {retrying ? 'Retrying…' : 'Try again'}
      </Button>
    </AlertDescription>
  </Alert>
);
