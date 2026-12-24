import type { ShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import type { ReportDefinition } from '@/lib/reports/types';

/**
 * MYK9-3251: the Reports picker as a short everyday list plus one collapsed "More reports"
 * group. The everyday ten are PROPOSED defaults for secretary validation (owner, 2026-12-19),
 * not usage data, so they live in this one table and nowhere else.
 *
 * The groups never reorder: the group matching the show's phase only gets a quiet "Now" label.
 * A report listed here but not eligible for the show (another registry) simply drops out, so a
 * UKC show sees no AKC High in Trial and an ASCA show sees its own.
 */
export interface EverydayGroupSpec {
  id: 'before' | 'during' | 'results' | 'financials';
  label: string;
  /** The show phase that earns this group the "Now" label; none for Financials. */
  nowPhase?: Exclude<ShowTimePhase, 'unknown'>;
  reportIds: readonly string[];
}

export const EVERYDAY_GROUPS: readonly EverydayGroupSpec[] = [
  {
    id: 'before',
    label: 'Before',
    nowPhase: 'before',
    reportIds: [
      'before-trial-packet',
      'show-catalog',
      'armband-labels',
      'judges-schedule',
      'show-flyer',
    ],
  },
  {
    id: 'during',
    label: 'During',
    nowPhase: 'during',
    reportIds: ['check-in-sheet', 'scoresheet'],
  },
  {
    id: 'results',
    label: 'Results',
    nowPhase: 'after',
    reportIds: ['results-sheet', 'result-labels', 'high-in-trial', 'asca-high-in-trial'],
  },
  { id: 'financials', label: 'Financials', reportIds: ['financial-report'] },
];

/** The four entry count variants keep their own templates; they are only grouped here. */
export const ENTRY_COUNT_REPORT_IDS: readonly string[] = [
  'show-entry-counts',
  'trial-entry-counts',
  'breed-entry-counts',
  'judge-entry-counts',
];

/** Ordering is easy to forget before a show, so it leads the rest of "More reports". */
const OTHER_REPORTS_LEAD: readonly string[] = ['ribbon-counts'];

export interface PickerGroup {
  id: string;
  label: string;
  isNow: boolean;
  reports: ReportDefinition[];
}

export interface ReportPickerModel {
  everyday: PickerGroup[];
  more: PickerGroup[];
  /** Distinct eligible reports inside "More reports", counted, never typed. */
  moreCount: number;
  moreLabel: string;
  /** Every eligible report once, in the order the list shows them: the favorites order too. */
  canonical: ReportDefinition[];
}

const EVERYDAY_IDS = new Set(EVERYDAY_GROUPS.flatMap(group => group.reportIds));

function pick(eligible: readonly ReportDefinition[], ids: readonly string[]): ReportDefinition[] {
  return ids
    .map(id => eligible.find(report => report.id === id))
    .filter((report): report is ReportDefinition => report !== undefined);
}

function describeMoreLabel(more: readonly ReportDefinition[], count: number): string {
  const registries = [
    ...new Set(more.flatMap(report => (report.registryId ? [report.registryId] : []))),
  ].sort();
  const forms = registries.length > 0 ? ` & ${registries.join(', ')} forms` : '';
  return `More reports${forms} (${count})`;
}

export function buildReportPickerModel(
  eligible: readonly ReportDefinition[],
  showPhase: ShowTimePhase
): ReportPickerModel {
  const everyday = EVERYDAY_GROUPS.map(spec => ({
    id: spec.id,
    label: spec.label,
    isNow: spec.nowPhase !== undefined && spec.nowPhase === showPhase,
    reports: pick(eligible, spec.reportIds),
  })).filter(group => group.reports.length > 0);

  const rest = eligible.filter(report => !EVERYDAY_IDS.has(report.id));
  const entryCounts = pick(rest, ENTRY_COUNT_REPORT_IDS);
  const afterCounts = rest.filter(report => !ENTRY_COUNT_REPORT_IDS.includes(report.id));
  const officialForms = afterCounts.filter(report => report.registryId !== undefined);
  const others = afterCounts.filter(report => report.registryId === undefined);
  const otherReports = [
    ...pick(others, OTHER_REPORTS_LEAD),
    ...others.filter(report => !OTHER_REPORTS_LEAD.includes(report.id)),
  ];
  const more = [
    { id: 'entry-counts', label: 'Entry counts', isNow: false, reports: entryCounts },
    {
      id: 'official-forms',
      label: 'Official forms and certifications',
      isNow: false,
      reports: officialForms,
    },
    { id: 'other-reports', label: 'Other reports', isNow: false, reports: otherReports },
  ].filter(group => group.reports.length > 0);

  const moreReports = more.flatMap(group => group.reports);
  const canonical = [...everyday.flatMap(group => group.reports), ...moreReports];
  return {
    everyday,
    more,
    moreCount: moreReports.length,
    moreLabel: describeMoreLabel(moreReports, moreReports.length),
    canonical,
  };
}

/** Is this report inside the collapsed "More reports" group? */
export function isInMoreReports(model: ReportPickerModel, reportId: string): boolean {
  return model.more.some(group => group.reports.some(report => report.id === reportId));
}
