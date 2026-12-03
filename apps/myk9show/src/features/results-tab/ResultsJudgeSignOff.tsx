import { CheckCircle2, Circle, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';

import { Button } from '@/components/ui/button';
import {
  getCockpitJudgeDayCatalogHref,
  getCockpitReportHref,
} from '@/features/show-map/cockpit/cockpitRoutes';
import { getOverviewFocusHref } from './resultsTabRoutes';
import { judgeSignOffWording } from '@/features/show-map/judgeSignOff';
import type { JudgeSignOffGroup } from './judgeSignOffGroup';

interface ResultsJudgeSignOffProps {
  showId: string;
  group: JudgeSignOffGroup;
  /** Where the Result Catalog's Back goes: this page. */
  returnTo: string;
  pending: boolean;
  onUndo: (classId: string) => void;
  /** Name each class's trial even when the group holds one trial (a class with no judge set). */
  nameTrial?: boolean;
}

/**
 * The classes behind one judge's day on Results (MYK9-1031, moved into the judge-day row by
 * MYK9-2693): each class's sign-off state, the way to mark a scored class complete, and its own
 * undo. Recording the day's initials is the row's button, since the judge initials once for every
 * class they judged that day.
 */
export function ResultsJudgeSignOff({
  showId,
  group,
  returnTo,
  pending,
  onUndo,
  nameTrial = false,
}: ResultsJudgeSignOffProps) {
  const wording = judgeSignOffWording(group.registryId);
  // Two trials on one judge day can hold a class of the same name: say which one each row is.
  const spansTrials = nameTrial || new Set(group.classes.map(item => item.trialLabel)).size > 1;
  // MYK9-1036: the catalog for this judge's day alone, not the trial or show that contains it.
  const printHref = group.catalogJudgeDay
    ? getCockpitJudgeDayCatalogHref({ showId, ...group.catalogJudgeDay, returnTo })
    : getCockpitReportHref({ reportId: 'result-catalog', scope: group.catalogScope, returnTo });
  return (
    <div className="space-y-2 pt-2">
      <ul className="divide-y divide-border rounded-md border">
        {group.classes.map(item => (
          <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
            <span className="flex min-w-0 items-center gap-2 text-sm">
              {item.signedOffAt ? (
                <CheckCircle2 className="h-4 w-4 flex-none text-success" aria-hidden="true" />
              ) : (
                <Circle className="h-4 w-4 flex-none text-muted-foreground" aria-hidden="true" />
              )}
              <span className="truncate">
                {item.name}
                {spansTrials && (
                  <span className="text-xs text-muted-foreground"> · {item.trialLabel}</span>
                )}
              </span>
              {item.needsCompletion && !item.signedOffAt ? (
                <Link
                  to={getOverviewFocusHref(showId, item.id)}
                  aria-label={`Mark complete first: ${item.name}${spansTrials ? `, ${item.trialLabel}` : ''}`}
                  className="inline-flex min-h-11 items-center text-xs font-medium text-primary hover:underline"
                >
                  Mark complete first
                </Link>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {item.signedOffAt
                    ? wording.doneStatusLabel
                    : item.runFinished
                      ? wording.needsStatusLabel
                      : 'Still running'}
                </span>
              )}
            </span>
            {item.signedOffAt && (
              <Button
                type="button"
                variant="outline"
                size="touch"
                disabled={pending}
                aria-label={`${wording.undoActionLabel}: ${item.name}${spansTrials ? `, ${item.trialLabel}` : ''}`}
                onClick={() => onUndo(item.id)}
              >
                {wording.undoActionLabel}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <Button asChild variant="ghost" className="min-h-11 gap-2">
        <Link to={printHref}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          Print marked catalog
        </Link>
      </Button>
    </div>
  );
}
