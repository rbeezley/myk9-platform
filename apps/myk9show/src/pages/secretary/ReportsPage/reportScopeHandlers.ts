import { getReportById } from '@/lib/reports/reportRegistry';
import type { ReportDefinition, ReportScope } from '@/lib/reports/types';
import type { TrialReportOption } from './reportScopedRegistries';
import type { useReportTrialPick } from './useReportTrialPick';

/** What picking a report, a trial or a class does to the rest of the page's scope. */
export function reportScopeHandlers({
  trialPick,
  scopeKind,
  report,
  trials,
  clearJudgeDay,
  setReportType,
  setSortOrder,
  setClassId,
  setDogId,
}: {
  trialPick: ReturnType<typeof useReportTrialPick>;
  scopeKind: ReportScope['kind'];
  report: ReportDefinition | undefined;
  trials: TrialReportOption[];
  clearJudgeDay: () => void;
  setReportType: (value: string) => void;
  setSortOrder: (value: string) => void;
  setClassId: (value: string) => void;
  setDogId: (value: string) => void;
}) {
  return {
    handleReportTypeChange: (value: string) => {
      setReportType(value);
      const newReport = getReportById(value);
      setSortOrder(newReport?.defaultSort ?? 'run-order');
      const dropped = trialPick.leaveFor(newReport, trials);
      const unsupported = !newReport?.scopes.includes(scopeKind);
      const keepsTrial = scopeKind === 'class' && newReport?.scopes.includes('trial');
      if (!dropped && unsupported && !keepsTrial) trialPick.pick('all', newReport);
      if (dropped || unsupported) setClassId('all');
      setDogId('all');
    },
    handleTrialChange: (value: string) => {
      clearJudgeDay();
      trialPick.pick(value, report);
      setDogId('all');
      setClassId('all');
    },
    handleClassChange: (value: string) => {
      clearJudgeDay();
      trialPick.keep();
      setClassId(value);
    },
  };
}
