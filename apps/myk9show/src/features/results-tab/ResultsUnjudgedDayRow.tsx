import { Printer } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';

import { ResultsJudgeSignOff } from './ResultsJudgeSignOff';
import { markedCatalogHref, type JudgeSignOffGroup } from './judgeSignOffGroup';
import { getOverviewFocusHref, judgeDayAnchorId } from './resultsTabRoutes';

/**
 * A finished class with no judge set still owes its sign-off, but has no judge review packet or
 * judge's record to print (nobody to address them to). Its row records the initials and lists the
 * class, so the Finish list's initials line always has somewhere to land (MYK9-2693).
 *
 * MYK9-3249: one class is named once, with "Judge not set", its status and Record initials
 * together; Set judge opens that class on Show Desk, where its judge is chosen. Several classes
 * keep their own list (each with its status and undo) under one "Judge not set" heading.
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
  const single = group.classes.length === 1 ? group.classes[0] : undefined;
  const classAndTrial = [
    group.classes.map(item => item.name).join(', '),
    group.classes[0]?.trialLabel,
  ]
    .filter(Boolean)
    .join(', ');
  // The day heading above names the day; the day stays in the accessible names, which have no
  // heading around them.
  const where = [classAndTrial, group.dayLabel].filter(Boolean).join(', ');
  const status = signed
    ? wording.doneStatusLabel
    : single && !single.runFinished
      ? 'Still running'
      : wording.needsStatusLabel;
  const firstClass = group.classes[0];
  const showsRecordInitials = !signed && group.recordClassIds.length > 0;
  const showsUndo = Boolean(single?.signedOffAt);
  const showsMarkComplete = Boolean(single?.needsCompletion && !single.signedOffAt);
  // Undo is a rare reversal, so it stays quiet; setting the judge is still the open work.
  const hasOtherOutlineAction = showsRecordInitials || showsMarkComplete;
  return (
    // A Needs Attention link to this judge's day (an assigned judge whose name is not on this
    // device lands here too) scrolls to this row.
    <li id={judgeDayAnchorId(group.key)} className="space-y-1 px-3 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-medium">
            {single ? `${single.name} · ${single.trialLabel}` : 'Judge not set'}
          </span>
          <span className="block text-muted-foreground">
            {single ? `Judge not set · ${status}` : `${group.classes[0]?.trialLabel ?? ''}`}
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-2">
          {showsRecordInitials && (
            <Button
              type="button"
              variant="outline"
              className="min-h-11"
              disabled={pending}
              aria-label={wording.recordActionLabel(undefined, where)}
              onClick={() => onRecordInitials(group.recordClassIds, group.registryId)}
            >
              {wording.recordActionLabel(undefined, '')}
            </Button>
          )}
          {single && showsUndo && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              disabled={pending}
              aria-label={`${wording.undoActionLabel}: ${where}`}
              onClick={() => onUndo(single.id, group.registryId)}
            >
              {wording.undoActionLabel}
            </Button>
          )}
          {single && showsMarkComplete && (
            <Button asChild variant="outline" className="min-h-11">
              <Link
                to={getOverviewFocusHref(showId, single.id)}
                aria-label={`Mark complete first: ${where}`}
              >
                Mark complete first
              </Link>
            </Button>
          )}
          {firstClass && (
            <Button
              asChild
              variant={hasOtherOutlineAction ? 'ghost' : 'outline'}
              className="min-h-11"
            >
              <Link
                to={getOverviewFocusHref(showId, firstClass.id)}
                aria-label={`Set judge: ${where}`}
              >
                Set judge
              </Link>
            </Button>
          )}
        </span>
      </div>
      {single ? (
        <Button asChild variant="ghost" className="min-h-11 gap-2">
          <Link to={markedCatalogHref(showId, group, returnTo)}>
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print marked catalog
          </Link>
        </Button>
      ) : (
        <ResultsJudgeSignOff
          showId={showId}
          group={group}
          returnTo={returnTo}
          pending={pending}
          onUndo={classId => onUndo(classId, group.registryId)}
          nameTrial
        />
      )}
    </li>
  );
}
