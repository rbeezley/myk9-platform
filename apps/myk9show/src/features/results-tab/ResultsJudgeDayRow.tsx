import { Button } from '@/components/ui/button';
import {
  judgeRecordReminder,
  type JudgeRecord,
} from '@/features/show-map/cockpit/trialPacket/judgeRecord';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';

import { judgeDayAnchorId } from './resultsTabRoutes';
import { JudgeRecordDeliveryNote } from './JudgeRecordDeliveryNote';
import { ResultsJudgeSignOff } from './ResultsJudgeSignOff';
import type { JudgeSignOffGroup } from './judgeSignOffGroup';
import { judgeDayStep } from './judgeDayStep';

interface ResultsJudgeDayRowProps {
  showId: string;
  record: JudgeRecord;
  /** The sign-off group for this judge's day, or null when no class of it takes one. */
  group: JudgeSignOffGroup | null;
  printed: boolean;
  doneWord: string;
  /** A class has finished or a dog is scored: there is something for "Print results so far". */
  hasResults: boolean;
  returnTo: string;
  pending: boolean;
  onPrint: (record: JudgeRecord) => void;
  onOpenRecord: (record: JudgeRecord) => void;
  onRecordInitials: (classIds: readonly string[], registryId: string) => void;
  onUndo: (classId: string, registryId: string) => void;
}

/** S21 (MYK9-3190): the print is not remembered across a reload, so the way past it says so. */
const ALREADY_PRINTED = 'Already printed? ';

/** One judge on one day: one button that follows the day, and the classes behind it. */
export function ResultsJudgeDayRow({
  showId,
  record,
  group,
  printed,
  doneWord,
  hasResults,
  returnTo,
  pending,
  onPrint,
  onOpenRecord,
  onRecordInitials,
  onUndo,
}: ResultsJudgeDayRowProps) {
  const step = judgeDayStep(record, printed);
  const wording = judgeSignOffWording(record.registryId);
  const who = `${record.judgeName}, ${record.dayLabel}`;
  const finished = record.review.finishedCount;
  const recordIds = group?.recordClassIds ?? [];
  const needsCompletion = group?.classes.some(item => item.needsCompletion) ?? false;
  const status =
    step === 'initialled'
      ? `All ${doneWord}`
      : step === 'so-far'
        ? `${finished} of ${record.classCount} ${record.classCount === 1 ? 'class' : 'classes'} done · ${doneWord === 'initialled' ? 'Initials' : 'Signature'} later`
        : `${record.classCount === 1 ? 'Class' : 'All classes'} done · ${wording.needsStatusLabel}`;
  // Why the initials cannot be recorded yet, when the day is done but nothing is recordable.
  const blocked =
    step === 'for-initials' || step === 'record'
      ? recordIds.length > 0
        ? null
        : needsCompletion
          ? 'Mark each class complete first.'
          : wording.checklistEndOfDayDetail
      : null;
  const recordButton = (quiet: boolean) => (
    <Button
      type="button"
      variant={quiet ? 'ghost' : 'outline'}
      className="min-h-11"
      disabled={pending || recordIds.length === 0}
      aria-label={`${quiet ? ALREADY_PRINTED : ''}${wording.recordActionLabel(record.judgeName, record.dayLabel)}`}
      onClick={() => onRecordInitials(recordIds, record.registryId)}
    >
      {quiet ? ALREADY_PRINTED : ''}
      {wording.recordActionLabel(undefined, '')}
    </Button>
  );
  const printButton = (label: string, variant: 'outline' | 'ghost' = 'outline') => (
    <Button
      type="button"
      variant={variant}
      className="min-h-11"
      aria-label={`${label}: ${who}`}
      onClick={() => onPrint(record)}
    >
      {label}
    </Button>
  );
  const reminder = judgeRecordReminder(record.registryId);
  return (
    <li
      id={group ? judgeDayAnchorId(group.key) : undefined}
      data-judge-day={record.day}
      className="space-y-1 px-3 py-2 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-medium">{record.judgeName}</span>
          <span className="block text-muted-foreground">{status}</span>
          {blocked && <span className="block text-muted-foreground">{blocked}</span>}
          {step === 'so-far' && !hasResults && (
            <span className="block text-muted-foreground">
              Results to print appear once the first dog is scored.
            </span>
          )}
          {step === 'initialled' && reminder && (
            <span className="block text-muted-foreground">{reminder}</span>
          )}
          {step === 'initialled' && record.judgeId && (
            <JudgeRecordDeliveryNote showId={showId} judgeId={record.judgeId} day={record.day} />
          )}
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {step === 'so-far' && hasResults && printButton('Print results so far')}
          {step === 'for-initials' && (
            <>
              {printButton('Print results for initials')}
              {recordButton(true)}
            </>
          )}
          {step === 'record' && (
            <>
              {recordButton(false)}
              {printButton('Print again', 'ghost')}
            </>
          )}
          {step === 'initialled' && (
            <>
              <Button
                type="button"
                variant="outline"
                className="min-h-11"
                aria-label={`Judge's record: ${who}`}
                onClick={() => onOpenRecord(record)}
              >
                Judge&apos;s record
              </Button>
              {printButton('Print again', 'ghost')}
            </>
          )}
        </span>
      </div>
      {group && (
        <details open={needsCompletion || undefined}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted-foreground">
            {`${group.signedCount} of ${group.classes.length} ${group.classes.length === 1 ? 'class' : 'classes'} ${doneWord}`}
          </summary>
          <ResultsJudgeSignOff
            showId={showId}
            group={group}
            returnTo={returnTo}
            pending={pending}
            onUndo={classId => onUndo(classId, group.registryId)}
          />
        </details>
      )}
    </li>
  );
}
