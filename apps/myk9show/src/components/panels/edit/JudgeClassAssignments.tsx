import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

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
export function AssignJudgesToClasses({
  onAssign,
  needsSave = false,
}: {
  onAssign: () => void;
  /** A new show type is not saved yet, so the classes still ask for the old one's judges. */
  needsSave?: boolean;
}) {
  return (
    <div className="self-start">
      <Button type="button" variant="outline" size="touch" disabled={needsSave} onClick={onAssign}>
        Assign judges to classes
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </Button>
      {needsSave && (
        <p className="mt-1 text-sm text-muted-foreground">Save the new show type first.</p>
      )}
    </div>
  );
}
