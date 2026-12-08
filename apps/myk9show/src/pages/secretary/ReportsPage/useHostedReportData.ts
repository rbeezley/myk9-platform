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
import { useMemo } from 'react';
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
import { useWaitlistReportQuery } from './useWaitlistReportQuery';
import { getShowActivity } from '@/features/show-activity/api';
import type { ShowActivityRow } from '@/features/show-activity/types';
import { fetchShowAccessCodes } from '@/components/secretary/fetchShowAccessCodes';
import type { ReportJudgeSupplyRow } from '@/features/judge-supplies/types';

/** Report ids whose component needs entry-form data passed in. */
export const ENTRY_FORM_REPORT_IDS = new Set(['akc-scent-work-entry-form']);

/** Report ids whose component needs judge-supply rows passed in. */
export const JUDGE_SUPPLY_REPORT_IDS = new Set(['judge-supply-checklist']);

/** Report ids whose component needs waitlist rows passed in. */
export const WAITLIST_REPORT_IDS = new Set(['waitlist-report']);

/** Report ids whose component needs the show's activity lines passed in (MYK9-1948). */
export const SHOW_ACTIVITY_REPORT_IDS = new Set(['show-activity']);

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
  /** The show's IANA time zone; the Show activity report prints its times in it (MYK9-1948). */
  timeZone?: string;
}

export interface HostedReportData {
  entryFormData?: ReportEntryFormData;
  judgeSupplies?: ReportAsyncData<unknown[]>;
  waitlist?: ReportAsyncData<ReportWaitlistRow[]>;
  showActivity?: ReportAsyncData<ShowActivityRow[]> & { timeZone: string };
  hospitalityPlan?: ReportAsyncData<HospitalityPlanDay[]>;
  formMoney?: ReportAsyncData<FormMoneyRead>;
  officials?: TrialOfficials;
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

export function useHostedReportData({
  reportType,
  showId,
  trialId,
  dogId,
  classIds,
  trials,
  sourceEntries,
  timeZone,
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

  const waitlistQuery = useWaitlistReportQuery(showId, classIds, needsWaitlist);

  // MYK9-1948: an online-only look-back (the default 'online' network mode): offline it pauses,
  // and a paused read with no rows is `unavailable`. Never a cached answer: it is a record.
  const needsActivity = SHOW_ACTIVITY_REPORT_IDS.has(reportType) && Boolean(showId);
  const activityQuery = useQuery({
    queryKey: queryKeys.showActivityTimeline(showId ?? ''),
    queryFn: () => getShowActivity(showId as string),
    enabled: needsActivity,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });

  const needsHospitality = HOSPITALITY_REPORT_IDS.has(reportType) && Boolean(showId);
  const hospitalityQuery = useHospitalityPlan(showId, trials ?? [], needsHospitality);

  const formMoneyRead = useFormMoneyReport(
    showId,
    FORM_MONEY_REPORT_IDS.has(reportType),
    sourceEntries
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
    ...(needsWaitlist ? [readinessOf(waitlistQuery)] : []),
    ...(needsActivity ? [readinessOf(activityQuery)] : []),
    ...(needsHospitality ? [hospitalityQuery.readiness] : []),
    ...formMoneyRead.readiness,
    // MYK9-1386: a failed or offline officials read prints the form's blank
    // lines (what it always did), so it settles rather than blocking Print;
    // only an in-flight read does, so the names are not printed late.
    ...(needsOfficials
      ? [
          readinessOf(officialsQuery, {
            hasData:
              officialsQuery.data !== undefined ||
              officialsQuery.isError ||
              officialsQuery.fetchStatus === 'paused',
            isError: false,
          }),
        ]
      : []),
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

  const { data: activityRows, isLoading: activityLoading, isError: activityError } = activityQuery;
  const showActivity = useMemo<
    (ReportAsyncData<ShowActivityRow[]> & { timeZone: string }) | undefined
  >(
    () =>
      needsActivity
        ? {
            data: activityRows ?? [],
            isLoading: activityLoading,
            isError: activityError,
            timeZone: timeZone ?? 'UTC',
          }
        : undefined,
    [needsActivity, activityRows, activityLoading, activityError, timeZone]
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
    ...(judgeSupplies ? { judgeSupplies } : {}),
    ...(waitlist ? { waitlist } : {}),
    ...(showActivity ? { showActivity } : {}),
    ...(hospitalityPlan ? { hospitalityPlan } : {}),
    ...(needsOfficials && officialsQuery.data ? { officials: officialsQuery.data } : {}),
    hostedState,
    refetch: () => {
      if (needsEntryForm) {
        void queryClient.invalidateQueries({ queryKey: ['entry-form-data', showId] });
      }
      if (needsSupplies) {
        void supplies.refetch();
        void judgeCodes.refetch();
      }
      if (needsOfficials) void officialsQuery.refetch();
      if (needsHospitality) hospitalityQuery.refetch();
      formMoneyRead.refetch();
      if (needsActivity) void activityQuery.refetch();
      if (needsWaitlist) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.showWaitlistReport(showId ?? ''),
        });
      }
    },
  };
}
