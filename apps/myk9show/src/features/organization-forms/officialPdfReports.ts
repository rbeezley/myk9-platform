import type { ReportProps } from '@/lib/reports/types';
import { getTrialRegistry } from '@/features/registries';
import {
  ascaGrossReceiptsCopies,
  buildASCAScentDetectionGrossReceiptsValues,
} from './ascaScentDetectionGrossReceipts';
import { buildASCAScentDetectionPostEventEvaluationValues } from './ascaScentDetectionPostEventEvaluation';
import { buildAKCJudgeReportValues } from './akcJudgeReport';
import { buildAKCTrialChairmanReportValues } from './akcTrialChairmanReport';
import { buildAKCTrialSecretaryReportValues } from './akcTrialSecretaryReport';
import { entriesAtClosing } from './akcTrialSecretaryReportPolicy';
import {
  getOrganizationFormTemplate,
  type OrganizationFormTemplateId,
} from './organizationFormTemplates';
import { findMissingPdfRequiredFieldLabels } from './pdfFormCompleteness';
import type { PdfFormFillValues } from './pdfForm';
import { judgeReportCopies } from '@/lib/reports/trialJudges';
import {
  buildUKCNoseworkTrialReportValues,
  countUKCNoseworkEntries,
} from './ukcNoseworkTrialReport';

// Loaded on demand: the drawn forms bring pdf-lib, which the Reports page keeps out of its bundle.
const loadAscaTrialForms = () => import('./ascaScentDetectionTrialForms');
const loadUKCJudgesBook = () => import('./ukcNoseworkJudgesBook');
const loadUKCScoreSheet = () => import('./ukcNoseworkScoreSheet');

type ReportIdWithOfficialPdf =
  | 'akc-judge-report'
  | 'trial-chairman-report'
  | 'trial-secretary-report'
  | 'asca-scent-detection-entry-form'
  | 'asca-scent-detection-trial-report'
  | 'asca-scent-detection-trial-roster'
  | 'asca-scent-detection-score-sheet'
  | 'asca-scent-detection-gross-receipts'
  | 'asca-scent-detection-post-event-evaluation'
  | 'ukc-nosework-judges-book-element'
  | 'ukc-nosework-judges-book-handler-discrimination'
  | 'ukc-nosework-trial-report'
  | 'ukc-nosework-trial-score-sheet';

export interface OfficialPdfReportConfig {
  actionLabel: string;
  downloadMode?: 'fillable' | 'static';
  filenamePrefix: string;
  /**
   * MYK9-3317: set on a form filled from the trial's entries, as the SAME count its builder
   * fills from, so Download is off only when the form would carry nothing. A static blank, or a
   * form filled only from event details, never sets this and stays downloadable.
   */
  hasEntriesToFill?: (props: ReportProps) => boolean;
  /** MYK9-3514: a form each judge files for themselves, one filled copy per returned props. */
  copies?: (props: ReportProps) => ReportProps[];
  /** MYK9-3683: a form with no fillable fields, drawn onto the official page. */
  draw?: (templateBytes: Uint8Array, props: ReportProps) => Promise<Uint8Array>;
  /** MYK9-3829: with a class picked, the form carries only that class's dogs. */
  followsClass?: boolean;
  /** MYK9-3683: one form for the whole event, so it is built from show-wide props. */
  showWide?: boolean;
  templateId: OrganizationFormTemplateId;
  values: (props: ReportProps) => PdfFormFillValues;
}

const AKC_TRIAL_SECRETARY_CONFIG = {
  actionLabel: 'Download AKC Trial Secretary PDF',
  filenamePrefix: 'akc-trial-secretary-report',
  // The form's "Total # of Entries at closing" counts every row but a superseded move-up half,
  // withdrawals included, so an all-withdrawn trial still downloads.
  hasEntriesToFill: props => entriesAtClosing(props.entries).length > 0,
  templateId: 'akc-scent-work-trial-secretary-report',
  values: buildAKCTrialSecretaryReportValues,
} as const satisfies OfficialPdfReportConfig;

const UKC_TRIAL_REPORT_CONFIG = {
  actionLabel: 'Download UKC Trial Report PDF',
  filenamePrefix: 'ukc-nosework-trial-report',
  // `countUKCNoseworkEntries` bills accepted entries (withdrawn, scratched and absent included).
  hasEntriesToFill: props => countUKCNoseworkEntries(props.entries).totalEntries > 0,
  templateId: 'ukc-nosework-trial-report',
  values: buildUKCNoseworkTrialReportValues,
} as const satisfies OfficialPdfReportConfig;

const UKC_JUDGES_BOOK_ELEMENT_CONFIG = {
  actionLabel: 'Download UKC Element Judges Book PDF',
  draw: async (templateBytes: Uint8Array, props: ReportProps) =>
    (await loadUKCJudgesBook()).buildUKCNoseworkJudgesBookPdf(templateBytes, props, 'element'),
  filenamePrefix: 'ukc-element-judges-book',
  templateId: 'ukc-nosework-judges-book-element',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const UKC_JUDGES_BOOK_HANDLER_DISCRIMINATION_CONFIG = {
  actionLabel: 'Download UKC Handler Discrimination Judges Book PDF',
  draw: async (templateBytes: Uint8Array, props: ReportProps) =>
    (await loadUKCJudgesBook()).buildUKCNoseworkJudgesBookPdf(
      templateBytes,
      props,
      'handler-discrimination'
    ),
  filenamePrefix: 'ukc-handler-discrimination-judges-book',
  templateId: 'ukc-nosework-judges-book-handler-discrimination',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const UKC_TRIAL_SCORE_SHEET_CONFIG = {
  actionLabel: 'Download UKC Trial Score Sheet PDF',
  draw: async (templateBytes: Uint8Array, props: ReportProps) =>
    (await loadUKCScoreSheet()).buildUKCNoseworkScoreSheetPdf(templateBytes, props),
  filenamePrefix: 'ukc-trial-score-sheet',
  followsClass: true,
  templateId: 'ukc-nosework-trial-score-sheet',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_ENTRY_FORM_CONFIG = {
  actionLabel: 'Download ASCA Entry Form PDF',
  downloadMode: 'static',
  filenamePrefix: 'asca-scent-detection-entry-form',
  templateId: 'asca-scent-detection-entry-form',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_TRIAL_REPORT_CONFIG = {
  actionLabel: 'Download ASCA Trial Report PDF',
  draw: async (templateBytes: Uint8Array, props: ReportProps) =>
    (await loadAscaTrialForms()).buildASCAScentDetectionTrialReportPdf(templateBytes, props),
  filenamePrefix: 'asca-scent-detection-trial-report',
  templateId: 'asca-scent-detection-trial-report',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_TRIAL_ROSTER_CONFIG = {
  actionLabel: 'Download ASCA Trial Roster PDF',
  draw: async (templateBytes: Uint8Array, props: ReportProps) =>
    (await loadAscaTrialForms()).buildASCAScentDetectionTrialRosterPdf(templateBytes, props),
  filenamePrefix: 'asca-scent-detection-trial-roster',
  templateId: 'asca-scent-detection-trial-roster',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_SCORE_SHEET_CONFIG = {
  actionLabel: 'Download ASCA Score Sheet PDF',
  downloadMode: 'static',
  filenamePrefix: 'asca-scent-detection-score-sheet',
  templateId: 'asca-scent-detection-score-sheet',
  values: emptyPdfValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_GROSS_RECEIPTS_CONFIG = {
  actionLabel: 'Download ASCA Gross Receipts PDF',
  copies: ascaGrossReceiptsCopies,
  filenamePrefix: 'asca-scent-detection-gross-receipts',
  showWide: true,
  templateId: 'asca-scent-detection-gross-receipts',
  values: buildASCAScentDetectionGrossReceiptsValues,
} as const satisfies OfficialPdfReportConfig;

const ASCA_POST_EVENT_EVALUATION_CONFIG = {
  actionLabel: 'Download ASCA Post-Event Evaluation PDF',
  filenamePrefix: 'asca-scent-detection-post-event-evaluation',
  templateId: 'asca-scent-detection-post-event-evaluation',
  values: buildASCAScentDetectionPostEventEvaluationValues,
} as const satisfies OfficialPdfReportConfig;

const AKC_JUDGE_REPORT_CONFIG = {
  actionLabel: 'Download AKC Judge PDF',
  filenamePrefix: 'akc-judge-report',
  copies: judgeReportCopies,
  templateId: 'akc-scent-work-judge-report',
  values: buildAKCJudgeReportValues,
} as const satisfies OfficialPdfReportConfig;

const AKC_TRIAL_CHAIRMAN_CONFIG = {
  actionLabel: 'Download AKC Trial Chairman PDF',
  filenamePrefix: 'akc-trial-chairman-report',
  templateId: 'akc-scent-work-trial-chairman-report',
  values: buildAKCTrialChairmanReportValues,
} as const satisfies OfficialPdfReportConfig;

/** True for a form that covers every trial of the event, whichever trial is picked. */
export function isShowWideOfficialPdfReport(reportId: string): boolean {
  return getOfficialPdfReportConfig(reportId, null)?.showWide === true;
}

export function getOfficialPdfReportConfig(
  reportId: string,
  props?: ReportProps | null
): OfficialPdfReportConfig | null {
  if (!isReportIdWithOfficialPdf(reportId)) return null;

  switch (reportId) {
    case 'trial-secretary-report':
      return isUKCTrial(props) ? UKC_TRIAL_REPORT_CONFIG : AKC_TRIAL_SECRETARY_CONFIG;
    case 'ukc-nosework-trial-report':
      // MYK9-3808: with no trial picked yet the form still has its button, which asks for one.
      return !props || isUKCTrial(props) ? UKC_TRIAL_REPORT_CONFIG : null;
    case 'asca-scent-detection-entry-form':
      return ASCA_ENTRY_FORM_CONFIG;
    case 'asca-scent-detection-trial-report':
      return ASCA_TRIAL_REPORT_CONFIG;
    case 'asca-scent-detection-trial-roster':
      return ASCA_TRIAL_ROSTER_CONFIG;
    case 'asca-scent-detection-score-sheet':
      return ASCA_SCORE_SHEET_CONFIG;
    case 'asca-scent-detection-gross-receipts':
      return ASCA_GROSS_RECEIPTS_CONFIG;
    case 'asca-scent-detection-post-event-evaluation':
      return ASCA_POST_EVENT_EVALUATION_CONFIG;
    case 'ukc-nosework-judges-book-element':
      return UKC_JUDGES_BOOK_ELEMENT_CONFIG;
    case 'ukc-nosework-judges-book-handler-discrimination':
      return UKC_JUDGES_BOOK_HANDLER_DISCRIMINATION_CONFIG;
    case 'ukc-nosework-trial-score-sheet':
      return UKC_TRIAL_SCORE_SHEET_CONFIG;
    case 'akc-judge-report':
      return AKC_JUDGE_REPORT_CONFIG;
    case 'trial-chairman-report':
      return AKC_TRIAL_CHAIRMAN_CONFIG;
    default:
      return assertNever(reportId);
  }
}

/**
 * True for reports whose template has no AcroForm fields at all (`downloadMode:
 * 'static'` with `values: emptyPdfValues`), so the panel copy can say the form
 * is blank instead of claiming it arrives filled in (MYK9-828). Every one of
 * these configs ignores `props`, so a null probe is safe.
 */
export function isStaticOfficialPdfReport(reportId: string): boolean {
  return getOfficialPdfReportConfig(reportId, null)?.downloadMode === 'static';
}

export function getOfficialPdfMissingFieldLabels(reportId: string, props: ReportProps): string[] {
  const config = getOfficialPdfReportConfig(reportId, props);
  if (!config) return [];

  const template = getOrganizationFormTemplate(config.templateId);
  const labels = officialPdfCopies(config, props).flatMap(copy =>
    findMissingPdfRequiredFieldLabels(template.requiredFields, config.values(copy))
  );
  return [...new Set(labels)];
}

export function officialPdfCopies(
  config: OfficialPdfReportConfig,
  props: ReportProps,
  classId = 'all'
): ReportProps[] {
  const selected =
    config.followsClass && classId !== 'all'
      ? { ...props, entries: props.entries.filter(entry => entry.classId === classId) }
      : props;
  return config.copies?.(selected) ?? [selected];
}

export function buildOfficialPdfFilename(
  config: OfficialPdfReportConfig,
  props: ReportProps,
  part?: number
): string {
  const trialNumber =
    sanitizeFilenameToken(props.trial?.trialNumber) || (config.showWide ? 'event' : 'trial');
  // Only a form split by judge needs the name, to keep its files apart.
  const judge = config.copies ? sanitizeFilenameToken(props.trial?.judgeName) : '';
  const suffix = `${judge ? `-${judge}` : ''}${part ? `-part-${part}` : ''}`;
  return `${config.filenamePrefix}-${trialNumber}${suffix}.pdf`;
}

function isReportIdWithOfficialPdf(reportId: string): reportId is ReportIdWithOfficialPdf {
  return (
    reportId === 'akc-judge-report' ||
    reportId === 'trial-chairman-report' ||
    reportId === 'trial-secretary-report' ||
    reportId === 'asca-scent-detection-entry-form' ||
    reportId === 'asca-scent-detection-trial-report' ||
    reportId === 'asca-scent-detection-trial-roster' ||
    reportId === 'asca-scent-detection-score-sheet' ||
    reportId === 'asca-scent-detection-gross-receipts' ||
    reportId === 'asca-scent-detection-post-event-evaluation' ||
    reportId === 'ukc-nosework-judges-book-element' ||
    reportId === 'ukc-nosework-judges-book-handler-discrimination' ||
    reportId === 'ukc-nosework-trial-report' ||
    reportId === 'ukc-nosework-trial-score-sheet'
  );
}

function isUKCTrial(props: ReportProps | null | undefined): boolean {
  return props?.trial ? getTrialRegistry(props.trial).id === 'UKC' : false;
}

function emptyPdfValues(): PdfFormFillValues {
  return {};
}

function assertNever(value: never): never {
  throw new Error(`Unhandled official PDF report id: ${value}`);
}

function sanitizeFilenameToken(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
