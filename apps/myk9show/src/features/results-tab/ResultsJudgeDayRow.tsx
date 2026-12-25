import { useState } from 'react';
import { CheckCircle2, ChevronRight, Circle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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
  /** The day is unfolded; folded, the day shows any delivery note itself. */
  dayOpen: boolean;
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

/** One judge on one day: a status that opens the classes, and the action that follows the day. */
export function ResultsJudgeDayRow({
  showId,
  record,
  group,
  printed,
  dayOpen,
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
  const signed = doneWord === 'signed';
  const status =
    step === 'initialled'
      ? `${signed ? 'Signature' : 'Initials'} recorded`
      : step === 'record'
        ? // Not "Printed": a cancelled print window looks the same as a printed one.
          `Waiting for ${signed ? 'signature' : 'initials'}`
        : step === 'for-initials'
          ? `Ready for ${signed ? 'signature' : 'initials'}`
          : finished === 0 && !hasResults
            ? 'Not started'
            : `${finished} of ${record.classCount} ${record.classCount === 1 ? 'class' : 'classes'} done`;
  // Open from the start when a class still has to be marked complete.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? needsCompletion;
  const Mark = step === 'initialled' ? CheckCircle2 : Circle;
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
      aria-label={wording.recordActionLabel(record.judgeName, record.dayLabel)}
      onClick={() => onRecordInitials(recordIds, record.registryId)}
    >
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
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Mark
          className={cn(
            'h-5 w-5 flex-none',
            step === 'initialled' ? 'text-success' : 'text-muted-foreground'
          )}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 basis-32">
          <span className="block font-medium">{record.judgeName}</span>
          {group ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${status}: ${who} classes`}
              onClick={() => setChosen(!open)}
              className="inline-flex min-h-11 items-center gap-1 text-left text-muted-foreground"
            >
              {status}
              <ChevronRight
                className={cn('h-4 w-4 flex-none transition-transform', open && 'rotate-90')}
                aria-hidden="true"
              />
            </button>
          ) : (
            <span className="block text-muted-foreground">{status}</span>
          )}
          {blocked && <span className="block text-muted-foreground">{blocked}</span>}
          {step === 'initialled' && reminder && (
            <span className="block text-muted-foreground">{reminder}</span>
          )}
          {dayOpen && step === 'initialled' && record.judgeId && (
            <JudgeRecordDeliveryNote showId={showId} judgeId={record.judgeId} day={record.day} />
          )}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {step === 'so-far' && hasResults && printButton('Print results so far')}
          {step === 'for-initials' && (
            <>
              {printButton('Print for initials')}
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
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              aria-label={`Judge's record: ${who}`}
              onClick={() => onOpenRecord(record)}
            >
              Judge&apos;s record
            </Button>
          )}
        </span>
      </div>
      {group && open && (
        <ResultsJudgeSignOff
          showId={showId}
          group={group}
          returnTo={returnTo}
          pending={pending}
          onUndo={classId => onUndo(classId, group.registryId)}
        />
      )}
    </li>
  );
}
