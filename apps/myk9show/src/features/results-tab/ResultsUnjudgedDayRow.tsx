import { Button } from '@/components/ui/button';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';

import { ResultsJudgeSignOff } from './ResultsJudgeSignOff';
import type { JudgeSignOffGroup } from './judgeSignOffGroup';

/**
 * A finished class with no judge set still owes its sign-off, but has no judge review packet or
 * judge's record to print (nobody to address them to). Its row records the initials and lists the
 * class, so the Finish list's initials line always has somewhere to land (MYK9-2693).
 */
export function ResultsUnjudgedDayRow({
  showId,
  group,
  returnTo,
  pending,
  onRecordInitials,
  onUndo,
}: {
  showId: string;
  group: JudgeSignOffGroup;
  returnTo: string;
  pending: boolean;
  onRecordInitials: (classIds: readonly string[], registryId: string) => void;
  onUndo: (classId: string, registryId: string) => void;
}) {
  const wording = judgeSignOffWording(group.registryId);
  const signed = group.classes.every(item => item.signedOffAt !== null);
  // The day heading above names the day, so the row names the class and trial; the day stays in
  // the button's accessible name, which has no heading around it.
  const classAndTrial = [
    group.classes.map(item => item.name).join(', '),
    group.classes[0]?.trialLabel,
  ]
    .filter(Boolean)
    .join(', ');
  const where = [classAndTrial, group.dayLabel].filter(Boolean).join(', ');
  return (
    <li className="space-y-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-medium">Judge not set</span>
          <span className="block">{classAndTrial}</span>
          <span className="block text-muted-foreground">
            {signed ? wording.doneStatusLabel : wording.needsStatusLabel}
          </span>
        </span>
        {group.recordClassIds.length > 0 && (
          <Button
            type="button"
            className="min-h-11"
            disabled={pending}
            aria-label={wording.recordActionLabel(undefined, where)}
            onClick={() => onRecordInitials(group.recordClassIds, group.registryId)}
          >
            {wording.recordActionLabel(undefined, '')}
          </Button>
        )}
      </div>
      <ResultsJudgeSignOff
        showId={showId}
        group={group}
        returnTo={returnTo}
        pending={pending}
        onUndo={classId => onUndo(classId, group.registryId)}
        nameTrial
      />
    </li>
  );
}
