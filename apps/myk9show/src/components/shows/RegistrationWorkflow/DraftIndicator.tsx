import { CheckCircle } from 'lucide-react';

interface DraftIndicatorProps {
  hasUnsavedChanges: boolean;
}

/**
 * Draft status for the pinned wizard header: "Draft saved" once the entry is stored on this
 * device, "Saving" while a change is waiting to be stored. A polite status region, so a screen
 * reader hears the change without losing its place.
 */
export function DraftIndicator({ hasUnsavedChanges }: DraftIndicatorProps) {
  return (
    <div
      role="status"
      data-testid="draft-indicator"
      className="flex items-center gap-1 text-xs text-muted-foreground"
    >
      {hasUnsavedChanges ? (
        <span>Saving…</span>
      ) : (
        <>
          <CheckCircle className="h-3 w-3 text-success" aria-hidden="true" />
          <span>Draft saved</span>
        </>
      )}
    </div>
  );
}
