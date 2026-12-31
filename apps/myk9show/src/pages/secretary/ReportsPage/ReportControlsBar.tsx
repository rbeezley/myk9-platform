import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { getReportById } from '@/lib/reports/reportRegistry';
import { cn, formatClassLabel } from '@/lib/utils';
import { AlertTriangle, Download } from 'lucide-react';
import {
  FOREIGN_REPORT_NOTICE_ID,
  offeredLayoutOptions,
  type TrialReportOption,
} from './reportScopedRegistries';
import type { JudgeDayControl } from './useJudgeDayReportScope';
import { formatTrialOptionLabel } from '@/lib/reports/trialOptionLabel';

// Trial/class rows carry a non-null `name` (the canonical human label) plus
// nullable element/level/section/trial_number columns. Build the option label
// from the human fields and fall back to `name`, then to a generic label —
// never to the raw UUID `value`. (An empty SelectItem label makes shadcn's
// trigger echo the raw value — that was the "dropdowns show UUIDs" bug,
// TO-DOS 2026-06-09.) Both formatters carry a terminal fallback so the echo
// stays impossible even in the degenerate case where every human field is blank.
function formatClassOptionLabel(cls: {
  name: string;
  element: string;
  level: string;
  section: string;
}): string {
  return formatClassLabel(cls.element, cls.level, cls.name, cls.section) || 'Class';
}

function formatDogOptionLabel(dog: {
  callName: string;
  registeredName: string | null;
  armband: number | null;
}): string {
  const registered = dog.registeredName ? ` (${dog.registeredName})` : '';
  const armband = dog.armband != null ? ` · #${dog.armband}` : '';
  return `${dog.callName}${registered}${armband}`;
}

/**
 * MYK9-3317: a trigger is as wide as its choice needs, never a fixed box that cut the year off
 * "Trial 2 · 4/13/2027" or "Include Estimated Time". The minimum keeps a short pick from looking
 * cramped; a choice wider than the row wraps to a second line instead of being clipped.
 */
const REPORT_TRIGGER =
  'h-auto min-h-11 w-full whitespace-normal text-left sm:w-auto [&>span]:line-clamp-none [&>span:last-child]:shrink-0 [&>span:last-child]:self-center';

export interface OfficialPdfAction {
  disabled: boolean;
  isLoading: boolean;
  label: string;
  /** Why the button is disabled, said in a sentence rather than on the button. */
  disabledReason?: string | undefined;
  missingFieldLabels?: readonly string[] | undefined;
  onClick: () => void;
}

interface ReportControlsBarProps {
  reportType: string;
  trialId: string;
  classId: string;
  dogId: string;
  sortOrder: string;
  layout?: string | undefined;
  onLayoutChange?: ((value: string) => void) | undefined;
  trials: TrialReportOption[];
  /** MYK9-3808: the trials the picker lists, when fewer than `trials`; see resolveTrialChoice. */
  trialChoices?: TrialReportOption[] | undefined;
  offersAllTrials?: boolean | undefined;
  classes: Array<{
    id: string;
    name: string;
    element: string;
    level: string;
    section: string;
    trial_id: string;
  }>;
  dogs: Array<{
    id: string;
    callName: string;
    registeredName: string | null;
    armband: number | null;
  }>;
  /** The dog list failed to load, so an empty `dogs` means unknown, not none. */
  dogsUnavailable?: boolean;
  onTrialChange: (value: string) => void;
  onClassChange: (value: string) => void;
  onDogChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onPrint: () => void;
  /** Given only for a report that saves the sheet its preview shows. */
  onDownload?: (() => void) | undefined;
  /** The report is for a registry outside this scope: nothing may be printed. */
  printDisabled?: boolean;
  /** The notice that says why Print is off. The foreign-report notice unless told otherwise. */
  printNoticeId?: string | undefined;
  officialPdfAction?: OfficialPdfAction | undefined;
  judgeDay?: JudgeDayControl | undefined;
  /** A report's own action beside Print, e.g. the Financial Report's Export CSV. */
  extraAction?: React.ReactNode;
}

/** The line that says why Download is off; the disabled button points at it. */
const DOWNLOAD_REASON_ID = 'official-pdf-disabled-reason';

export function ReportControlsBar({
  reportType,
  trialId,
  classId,
  dogId,
  sortOrder,
  layout,
  onLayoutChange,
  trials,
  trialChoices = trials,
  offersAllTrials = true,
  classes,
  dogs,
  dogsUnavailable = false,
  onTrialChange,
  onClassChange,
  onDogChange,
  onSortChange,
  onPrint,
  onDownload,
  printDisabled = false,
  printNoticeId = FOREIGN_REPORT_NOTICE_ID,
  officialPdfAction,
  judgeDay,
  extraAction,
}: ReportControlsBarProps) {
  const selectedReport = getReportById(reportType);
  const hasTrialScope = selectedReport?.scopes.includes('trial') ?? false;
  const hasClassScope = selectedReport?.scopes.includes('class') ?? false;
  const hasDogFilter = selectedReport?.supportsDogFilter ?? false;
  const hasSortOptions = (selectedReport?.sortOptions.length ?? 0) > 0;

  const filteredClasses = trialId === 'all' ? classes : classes.filter(c => c.trial_id === trialId);

  // Base UI's SelectValue resolves the trigger label only from a currently-rendered
  // option; when the selected value has no matching mounted item (deep-link before
  // data loads, or a classId whose class is filtered out of the active trial) it
  // echoes the raw UUID `value`. The 2026-06-09 fix only corrected the open option
  // list — the collapsed trigger still printed UUIDs. Feed SelectValue an explicit
  // label resolved against the FULL list so a human name always shows. (Matches the
  // SimpleClassSelector / MessageShowComposer convention of passing explicit
  // SelectValue children.)
  const noTrialLabel = offersAllTrials ? 'All Trials' : 'Pick a trial';
  const selectedTrial = trials.find(t => t.id === trialId);
  const selectedTrialLabel = selectedTrial ? formatTrialOptionLabel(selectedTrial) : noTrialLabel;
  const selectedClassLabel =
    classId === 'all'
      ? 'All Classes'
      : (() => {
          const cls = classes.find(c => c.id === classId);
          return cls ? formatClassOptionLabel(cls) : 'All Classes';
        })();
  const selectedDogLabel =
    dogId === 'all'
      ? 'All Dogs'
      : (() => {
          const dog = dogs.find(d => d.id === dogId);
          return dog ? formatDogOptionLabel(dog) : 'All Dogs';
        })();
  // The sort trigger needs the same explicit label as the trial/class/dog triggers: its
  // option values are kebab-case strings (`run-order`) and the collapsed trigger would
  // otherwise print them. Resolve the human label from the report registry.
  const isPdfOnlyReport = selectedReport?.pdfOnly ?? false;
  const selectedSortLabel =
    selectedReport?.sortOptions.find(opt => opt.value === sortOrder)?.label ?? 'Sort by';

  const layoutOptions = offeredLayoutOptions(selectedReport, trials, trialId);
  const selectedLayoutLabel = (
    layoutOptions?.find(opt => opt.value === layout) ?? layoutOptions?.[0]
  )?.label;

  return (
    <div className="flex flex-col items-stretch gap-3 border-b px-4 py-3 sm:flex-row sm:flex-wrap sm:items-end">
      {/* Trial dropdown — hidden if report doesn't have trial/class scope */}
      {(hasTrialScope || hasClassScope) && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="trial-select" className="text-xs font-medium text-muted-foreground">
            Trial
          </label>
          <Select
            value={trialId}
            onValueChange={onTrialChange}
            disabled={!offersAllTrials && trialChoices.length === 0}
          >
            <SelectTrigger id="trial-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[160px]')}>
              <SelectValue placeholder={noTrialLabel}>{selectedTrialLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {offersAllTrials && <SelectItem value="all">All Trials</SelectItem>}
              {trialChoices.map(trial => (
                <SelectItem key={trial.id} value={trial.id}>
                  {formatTrialOptionLabel(trial)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Class dropdown — hidden if report doesn't have class scope */}
      {hasClassScope && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="class-select" className="text-xs font-medium text-muted-foreground">
            Class
          </label>
          <Select value={classId} onValueChange={onClassChange} disabled={trialId === 'all'}>
            <SelectTrigger id="class-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[200px]')}>
              <SelectValue placeholder="All Classes">{selectedClassLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {filteredClasses.map(cls => (
                <SelectItem key={cls.id} value={cls.id}>
                  {formatClassOptionLabel(cls)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Judge's day — the Result Catalog for one judge on one date, across trials. h-11: the
          secretary taps this at the ring, so it takes the 44px touch target. */}
      {judgeDay && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="judge-day-select" className="text-xs font-medium text-muted-foreground">
            Judge's day
          </label>
          <Select value={judgeDay.value} onValueChange={judgeDay.onChange}>
            <SelectTrigger id="judge-day-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[280px]')}>
              <SelectValue placeholder="All judges">{judgeDay.selectedLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {judgeDay.options.map(option => (
                <SelectItem key={option.key} value={option.key}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {judgeDay.notice && (
            <p className="text-xs text-muted-foreground" role="status">
              {judgeDay.notice}
            </p>
          )}
        </div>
      )}

      {/* Dog dropdown — hidden if report doesn't support dog filter */}
      {hasDogFilter && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="dog-select" className="text-xs font-medium text-muted-foreground">
            Dog
          </label>
          <Select value={dogId} onValueChange={onDogChange}>
            <SelectTrigger id="dog-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[240px]')}>
              <SelectValue placeholder="All Dogs">{selectedDogLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Dogs</SelectItem>
              {dogs.map(dog => (
                <SelectItem key={dog.id} value={dog.id}>
                  {formatDogOptionLabel(dog)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {dogsUnavailable && (
            <p className="text-xs text-destructive" role="alert">
              The dog list could not be loaded, so this filter is empty. It is not that this show
              has no dogs.
            </p>
          )}
        </div>
      )}

      {/* How the sheet is cut onto paper — only reports that offer more than one way. */}
      {layoutOptions && onLayoutChange && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="layout-select" className="text-xs font-medium text-muted-foreground">
            Sheet size
          </label>
          <Select value={layout ?? layoutOptions[0]?.value ?? ''} onValueChange={onLayoutChange}>
            <SelectTrigger id="layout-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[200px]')}>
              <SelectValue>{selectedLayoutLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {layoutOptions.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Sort dropdown — hidden if report has no sortOptions */}
      {hasSortOptions && selectedReport && (
        <div className="flex min-w-0 flex-col gap-1 sm:w-auto sm:max-w-full">
          <label htmlFor="sort-select" className="text-xs font-medium text-muted-foreground">
            Sort
          </label>
          <Select value={sortOrder} onValueChange={onSortChange}>
            <SelectTrigger id="sort-select" className={cn(REPORT_TRIGGER, 'sm:min-w-[160px]')}>
              <SelectValue placeholder="Sort by">{selectedSortLabel}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {selectedReport.sortOptions.map(opt => (
                <SelectItem key={opt.value} value={opt.value}>
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Action group — separated from the filter dropdowns above. On mobile the
          controls stack into one column, so a top border keeps "what to print"
          (filters) visually distinct from "print it" (actions). On desktop the
          group sits inline at the end of the wrapped row. */}
      <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-end sm:border-t-0 sm:pt-0 sm:ml-auto">
        {/* Hidden, not disabled, for download-only registry forms: there is no
            HTML page to send to a printer, so the button could only ever print
            a blank sheet. A disabled Print sitting beside an enabled Download
            would still read as "printing is the main action, and it is broken". */}
        {!isPdfOnlyReport && (
          <Button
            onClick={onPrint}
            disabled={printDisabled}
            aria-describedby={printDisabled ? printNoticeId : undefined}
            className="w-full sm:w-auto"
          >
            Print
          </Button>
        )}
        {onDownload && (
          <Button
            type="button"
            variant="outline"
            onClick={onDownload}
            disabled={printDisabled}
            aria-describedby={printDisabled ? printNoticeId : undefined}
            className="w-full sm:w-auto"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Download PDF
          </Button>
        )}
        {extraAction}
        {officialPdfAction && (
          <Button
            type="button"
            variant="outline"
            onClick={officialPdfAction.onClick}
            disabled={officialPdfAction.disabled || officialPdfAction.isLoading}
            aria-describedby={
              officialPdfAction.disabled && officialPdfAction.disabledReason
                ? DOWNLOAD_REASON_ID
                : undefined
            }
            className="w-full sm:w-auto"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {officialPdfAction.isLoading ? 'Preparing PDF…' : officialPdfAction.label}
          </Button>
        )}
        {officialPdfAction?.disabledReason && (
          <p id={DOWNLOAD_REASON_ID} className="text-xs text-muted-foreground sm:self-center">
            {officialPdfAction.disabledReason}
          </p>
        )}
      </div>
      {officialPdfAction?.missingFieldLabels?.length ? (
        <Alert
          role="status"
          className="basis-full border-warning/30 bg-warning/10 [&>svg]:text-warning"
        >
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Official PDF needs a quick review</AlertTitle>
          <AlertDescription>
            Fill before submitting: {officialPdfAction.missingFieldLabels.join(', ')}. You can still
            download the PDF and complete those fields there.
          </AlertDescription>
        </Alert>
      ) : null}
    </div>
  );
}
