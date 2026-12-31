/**
 * Async data that report components need but must not fetch themselves.
 *
 * MYK9-280: `ReportPreview` renders every report through
 * `ReactDOMServer.renderToStaticMarkup`, which renders into a detached tree with
 * NO provider context. A report component that calls a React Query hook throws
 * `No QueryClient set` there, and the error boundary replaces the whole preview —
 * in a production build the cause is minified away, so it presents as "Failed to
 * load component" with no clue. Two shipped reports were unreachable this way.
 *
 * The fix is not to wrap the detached render in a provider: `renderToStaticMarkup`
 * is synchronous, so a freshly-mounted query would only ever emit its loading
 * state and the report would print placeholder text instead of data. The fetch has
 * to finish BEFORE the markup is produced, which means it belongs to the host.
 *
 * MYK9-721: called ONCE, by ReportsPage, which hands the result to ReportPreview.
 * `hostedState` comes from the same `resolveReportReadiness` rule as the report
 * rows, so Print and the preview gate on one answer. Both reads here are
 * online-only PostgREST (no replica holds entry-form or judge-supply rows), so
 * they keep the default 'online' network mode: offline they pause, a paused read
 * with no rows is `unavailable`, and a paused refetch over settled rows is
 * printable.
 *
 * MYK9-717: the Waitlist Report's rows come from `waitlist_entries`, which the
 * report rows never carry. That read is a replica read (`networkMode:
 * 'always'`, see useWaitlistReportQuery), and joins the same rule.
 */
import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEntryFormData } from '@/hooks/queries/useEntryFormData';
import { useTrialOfficials } from '@/hooks/queries/useTrialOfficials';
import { queryKeys } from '@/lib/queryClient';
import {
  readinessOf,
  resolveReportReadiness,
  type ReadinessQuery,
  type ReportDataState,
} from '@/hooks/queries/reportReadiness';
import { showJudgeSuppliesService } from '@/features/judge-supplies/showJudgeSuppliesService';
import type {
  ReportAsyncData,
  ReportEntryFormData,
  ReportWaitlistRow,
  TrialOfficials,
} from '@/lib/reports/types';
import {
  useHospitalityPlan,
  type HospitalityTrialRef,
} from '@/features/lunch-orders/useHospitalityPlan';
import type { HospitalityPlanDay } from '@/features/lunch-orders/hospitalityPlan';
import type { FormMoneyRead } from '@/features/financial/formMoneyRead';
import { useFormMoneyReport } from '@/features/financial/useFormMoneyReport';
import { useRefundsWaitingReport } from '@/features/financial/useRefundsWaitingReport';
import type { RefundsWaiting } from '@/features/waiting-for-you/refundsToDecide';
import {
  useShowDeskPaymentTally,
  type DeskPaymentTally,
} from '@/features/payments/deskPayments/useShowDeskPaymentTally';
import { useWaitlistReportQuery } from './useWaitlistReportQuery';
import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';
import type { ReportJudgeSupplyRow } from '@/features/judge-supplies/types';
import { useExhibitorPasscode } from '@/components/reports/useExhibitorPasscode';

/** Report ids whose component needs entry-form data passed in. */
export const ENTRY_FORM_REPORT_IDS = new Set(['akc-scent-work-entry-form']);

/** Report ids whose component needs judge-supply rows passed in. */
export const JUDGE_SUPPLY_REPORT_IDS = new Set(['judge-supply-checklist']);

/** Report ids whose component prints the show's exhibitor passcode (MYK9-3465). */
export const PASSCODE_REPORT_IDS = new Set(['show-flyer']);

/** Report ids whose component needs waitlist rows passed in. */
export const WAITLIST_REPORT_IDS = new Set(['waitlist-report']);

/** Report ids whose component needs the Hospitality plan days passed in (MYK9-1695). */
export const HOSPITALITY_REPORT_IDS = new Set(['hospitality-plan']);

/** Report ids whose component needs the show's per-form money passed in (MYK9-2710). */
export const FORM_MONEY_REPORT_IDS = new Set(['financial-report']);

/** Report ids whose component prints the show's named chairman / secretary (MYK9-1386). */
export const OFFICIALS_REPORT_IDS = new Set(['trial-chairman-report', 'trial-secretary-report']);

export interface HostedReportDataOptions {
  reportType: string;
  showId: string | undefined;
  trialId?: string | undefined;
  dogId?: string | undefined;
  /** The page's settled class ids; `undefined` while they are not settled. */
  classIds?: readonly string[] | undefined;
  /** The show's trials; those sharing a date are one hospitality day. */
  trials?: readonly HospitalityTrialRef[] | undefined;
  /** The report's own entry rows; a change re-reads the Financial Report's money (MYK9-2710). */
  sourceEntries?: unknown;
}

export interface HostedReportData {
  entryFormData?: ReportEntryFormData;
  judgeSupplies?: ReportAsyncData<unknown[]>;
  waitlist?: ReportAsyncData<ReportWaitlistRow[]>;
  hospitalityPlan?: ReportAsyncData<HospitalityPlanDay[]>;
  formMoney?: ReportAsyncData<FormMoneyRead>;
  /** MYK9-3831: the Financial Report's refunds waiting for a decision. */
  refundsWaiting?: ReportAsyncData<RefundsWaiting>;
  /** MYK9-2480: the Financial Report's payments saved on this device, not in its totals. */
  deskPaymentsOnDevice?: DeskPaymentTally;
  officials?: TrialOfficials;
  exhibitorPasscode?: string;
  /**
   * Readiness of the hosted reads the selected report needs; `ready` when it
   * needs none. The preview writes markup only at `ready`: writing earlier
   * bakes the empty state into the iframe and never revisits it, which is the
   * blank-form failure this module exists to prevent.
   */
  hostedState: ReportDataState;
  /** Ask the hosted reads again (the preview's Try again). */
  refetch: () => void;
}

/** For hosts that render no hosted report (tests, and the default prop). */
export const NO_HOSTED_REPORT_DATA: HostedReportData = { hostedState: 'ready', refetch: () => {} };

/** An officials read that is not in flight counts as settled, read or not. */
function settledOfficials(read: ReadinessQuery): ReadinessQuery {
  return {
    ...read,
    hasData: read.hasData || read.isError || read.fetchStatus === 'paused',
    isError: false,
  };
}

export function useHostedReportData({
  reportType,
  showId,
  trialId,
  dogId,
  classIds,
  trials,
  sourceEntries,
}: HostedReportDataOptions): HostedReportData {
  const queryClient = useQueryClient();
  const needsEntryForm = ENTRY_FORM_REPORT_IDS.has(reportType) && Boolean(showId);
  const needsSupplies = JUDGE_SUPPLY_REPORT_IDS.has(reportType) && Boolean(showId);
  const needsWaitlist = WAITLIST_REPORT_IDS.has(reportType) && Boolean(showId);

  const entryForm = useEntryFormData({
    showId: showId ?? '',
    trialId,
    dogId,
    enabled: needsEntryForm,
    withSecretary: true,
  });

  const supplies = useQuery({
    queryKey: ['judge-supply-checklist-report', showId ?? ''] as const,
    queryFn: () => showJudgeSuppliesService.listForShow(showId as string),
    enabled: needsSupplies,
  });

  // MYK9-1951: each judge's ringside code prints on that judge's page. The codes are read
  // online by the RPC, which shows a manager every judge and an assigned judge only their own;
  // a failed or offline read prints the sheet without codes, so it settles rather than blocks.
  const judgeCodes = useQuery({
    queryKey: ['judge-supply-checklist-report', 'access-codes', showId ?? ''] as const,
    queryFn: async () => {
      const { data, error } = await fetchShowAccessCodes(showId as string);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    enabled: needsSupplies,
    retry: false,
    // Codes can be regenerated (and the old ones revoked) at any time: never print a cached set.
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  const needsPasscode = PASSCODE_REPORT_IDS.has(reportType) && Boolean(showId);
  const exhibitorPasscode = useExhibitorPasscode(showId, needsPasscode);

  const waitlistQuery = useWaitlistReportQuery(showId, classIds, needsWaitlist);

  const needsHospitality = HOSPITALITY_REPORT_IDS.has(reportType) && Boolean(showId);
  const hospitalityQuery = useHospitalityPlan(showId, trials ?? [], needsHospitality);

  // MYK9-2480: payments saved on this device, read from the device only. When they change (one
  // was sent, refused or saved), the money is read again, and that refresh holds Print, so the
  // totals never lag the line that says what they may not include.
  const needsDeskTally = FORM_MONEY_REPORT_IDS.has(reportType) && Boolean(showId);
  const deskTally = useShowDeskPaymentTally(needsDeskTally ? showId : undefined);
  // Only a change after the first settled read counts: the device's first answer is not news.
  const [seenTally, setSeenTally] = useState({ tally: deskTally, changes: 0 });
  if (seenTally.tally !== deskTally) {
    setSeenTally({
      tally: deskTally,
      changes: seenTally.tally.status === 'loading' ? seenTally.changes : seenTally.changes + 1,
    });
  }
  const moneySource = useMemo(
    () => [sourceEntries, seenTally.changes],
    [sourceEntries, seenTally.changes]
  );
  const formMoneyRead = useFormMoneyReport(
    showId,
    FORM_MONEY_REPORT_IDS.has(reportType),
    moneySource
  );

  const refundsRead = useRefundsWaitingReport(
    showId,
    FORM_MONEY_REPORT_IDS.has(reportType),
    moneySource
  );

  // One trial's report: 'all' (trialId undefined) prints no officials, so it reads none.
  const needsOfficials =
    OFFICIALS_REPORT_IDS.has(reportType) && Boolean(showId) && Boolean(trialId);
  const officialsQuery = useTrialOfficials(showId, needsOfficials);

  const needed: ReadinessQuery[] = [
    ...(needsEntryForm ? [entryForm.readiness] : []),
    ...(needsSupplies ? [readinessOf(supplies)] : []),
    ...(needsSupplies
      ? [
          readinessOf(judgeCodes, {
            hasData:
              judgeCodes.data !== undefined ||
              judgeCodes.isError ||
              judgeCodes.fetchStatus === 'paused',
            isError: false,
          }),
        ]
      : []),
    ...(needsPasscode ? [exhibitorPasscode.readiness] : []),
    ...(needsWaitlist ? [readinessOf(waitlistQuery)] : []),
    ...(needsHospitality ? [hospitalityQuery.readiness] : []),
    ...formMoneyRead.readiness,
    ...refundsRead.readiness,
    // MYK9-1386: a failed or offline officials read prints the form's blank
    // lines (what it always did), so it settles rather than blocking Print;
    // only an in-flight read does, so the names are not printed late.
    ...(needsOfficials ? [settledOfficials(readinessOf(officialsQuery))] : []),
    ...(needsEntryForm ? [settledOfficials(entryForm.secretaryRead)] : []),
  ];
  const hostedState = resolveReportReadiness(needed);

  const entryFormData: ReportEntryFormData | undefined = needsEntryForm
    ? {
        dogs: entryForm.dogs,
        secretary: entryForm.secretary,
        trials: entryForm.trials,
        show: entryForm.show,
        isLoading: entryForm.isLoading,
        isError: entryForm.isError,
      }
    : undefined;

  const judgeCodeByPerson = new Map(
    (judgeCodes.data ?? []).flatMap(row =>
      row.role === 'judge' && row.person_id && row.passcode ? [[row.person_id, row.passcode]] : []
    )
  );
  const judgeSupplies: ReportAsyncData<unknown[]> | undefined = needsSupplies
    ? {
        data: (supplies.data ?? []).map((row): ReportJudgeSupplyRow => ({
          ...row,
          judge_passcode: row.person_id ? (judgeCodeByPerson.get(row.person_id) ?? null) : null,
        })),
        isLoading: supplies.isLoading,
        isError: Boolean(supplies.error),
      }
    : undefined;

  // Memoized: the preview rewrites its frame whenever this identity changes.
  const { data: waitlistRows, isLoading: waitlistLoading, isError: waitlistError } = waitlistQuery;
  const waitlist = useMemo<ReportAsyncData<ReportWaitlistRow[]> | undefined>(
    () =>
      needsWaitlist
        ? { data: waitlistRows ?? [], isLoading: waitlistLoading, isError: waitlistError }
        : undefined,
    [needsWaitlist, waitlistRows, waitlistLoading, waitlistError]
  );

  const { days: hospitalityDays, isLoading: hospitalityLoading } = hospitalityQuery;
  const { isError: hospitalityError } = hospitalityQuery;
  const hospitalityPlan = useMemo<ReportAsyncData<HospitalityPlanDay[]> | undefined>(
    () =>
      needsHospitality
        ? { data: hospitalityDays, isLoading: hospitalityLoading, isError: hospitalityError }
        : undefined,
    [needsHospitality, hospitalityDays, hospitalityLoading, hospitalityError]
  );

  return {
    ...(entryFormData ? { entryFormData } : {}),
    ...formMoneyRead.hosted,
    ...refundsRead.hosted,
    ...(needsDeskTally ? { deskPaymentsOnDevice: deskTally } : {}),
    ...(judgeSupplies ? { judgeSupplies } : {}),
    ...(waitlist ? { waitlist } : {}),
    ...(hospitalityPlan ? { hospitalityPlan } : {}),
    ...(needsOfficials && officialsQuery.data ? { officials: officialsQuery.data } : {}),
    ...(needsPasscode && exhibitorPasscode.code
      ? { exhibitorPasscode: exhibitorPasscode.code }
      : {}),
    hostedState,
    refetch: () => {
      if (needsEntryForm) {
        void queryClient.invalidateQueries({ queryKey: ['entry-form-data', showId] });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.showOfficialsReports(showId ?? ''),
        });
      }
      if (needsSupplies) {
        void supplies.refetch();
        void judgeCodes.refetch();
      }
      if (needsOfficials) void officialsQuery.refetch();
      if (needsHospitality) hospitalityQuery.refetch();
      formMoneyRead.refetch();
      refundsRead.refetch();
      if (needsPasscode) void exhibitorPasscode.refetch();
      if (needsWaitlist) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.showWaitlistReport(showId ?? ''),
        });
      }
    },
  };
}
