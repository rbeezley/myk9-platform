import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EditPanelContext } from './useEditPanel';
import { useHasPersonnelDraft } from './usePersonnelDraft';

/** One assigned judge's class count. Says nothing while the classes are not known. */
export function JudgeClassCount({
  judgeId,
  counts,
}: {
  judgeId: string;
  counts: ReadonlyMap<string, number> | null;
}) {
  if (!counts) return null;
  const count = counts.get(judgeId) ?? 0;
  return (
    <p className="text-sm font-medium mt-1">
      {count === 0 ? 'No classes assigned' : `${count} ${count === 1 ? 'class' : 'classes'}`}
    </p>
  );
}

/**
 * The way from the show's judges to their classes (MYK9-3661): it opens Select classes, the one
 * place that assigns judges to many classes at once.
 */
export function AssignJudgesToClasses({ onAssign }: { onAssign: () => void }) {
  // Leaving with unsaved edits would skip the discard prompt, so the link waits, as the trial
  // links do. A judge just added here is not on the show until Save.
  const formChanges = React.useContext(EditPanelContext)?.hasChanges ?? false;
  const personnelChanges = useHasPersonnelDraft();
  const hasChanges = formChanges || personnelChanges;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        type="button"
        variant="outline"
        size="touch"
        disabled={hasChanges}
        aria-describedby={hasChanges ? 'assign-judges-hint' : undefined}
        onClick={onAssign}
      >
        Assign judges to classes
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Button>
      {hasChanges && (
        <p id="assign-judges-hint" className="text-sm text-muted-foreground">
          Save your changes first, then assign judges to classes.
        </p>
      )}
    </div>
  );
}
