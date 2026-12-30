import { useState } from 'react';
import type { ReportDefinition } from '@/lib/reports/types';
import { reportRequiresOneTrial, resolveTrialChoice, type TrialChoice } from './reportTrialChoice';
import { isReportForeignToScope, type TrialReportOption } from './reportScopedRegistries';

/**
 * The page's trial pick. `trialId` is what the report is built for and `pickedTrialId` is what the
 * user (or a link) chose: they differ when a one-trial report takes the only trial (MYK9-3808). A
 * pick made for a one-trial form never carries to a report that can cover every trial.
 */
export function useReportTrialPick(
  initialTrialId: string,
  initialReport: ReportDefinition | undefined
) {
  const [pickedTrialId, setPicked] = useState(initialTrialId);
  const [trialId, setTrialId] = useState(initialTrialId);
  const [madeForForm, setMadeForForm] = useState(() => reportRequiresOneTrial(initialReport));

  const pick = (value: string, report: ReportDefinition | undefined) => {
    setPicked(value);
    setMadeForForm(reportRequiresOneTrial(report));
  };

  return {
    trialId,
    pickedTrialId,
    /** The pick that narrows the report list: a form's trial never hides another registry's. */
    listTrialId: madeForForm ? 'all' : pickedTrialId,
    pick,
    /** A class chosen under the only trial makes that trial part of the pick. */
    keep: () => {
      if (pickedTrialId !== 'all' || trialId === 'all') return;
      setPicked(trialId);
      setMadeForForm(true);
    },
    /** Moving to `next`: true when the pick was dropped, so the class goes with it. */
    leaveFor: (next: ReportDefinition | undefined, trials: TrialReportOption[]): boolean => {
      if (!madeForForm || pickedTrialId === 'all') return false;
      // The next one-trial form keeps the pick, unless it is for another registry.
      if (
        next &&
        reportRequiresOneTrial(next) &&
        !isReportForeignToScope(next.id, trials, pickedTrialId)
      ) {
        return false;
      }
      setPicked('all');
      setMadeForForm(false);
      return true;
    },
    /**
     * Call once the trials are known. The trial list does not depend on the pick, so syncing
     * `trialId` during render settles in one pass.
     */
    offer: (report: ReportDefinition | undefined, trials: TrialReportOption[]): TrialChoice => {
      const choice = resolveTrialChoice(report, trials, pickedTrialId);
      if (choice.trialId !== trialId) setTrialId(choice.trialId);
      return choice;
    },
  };
}
