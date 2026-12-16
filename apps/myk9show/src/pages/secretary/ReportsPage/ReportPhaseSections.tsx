import { Link } from 'react-router-dom';
import { useState } from 'react';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { ChevronDown, Download, Printer } from 'lucide-react';

import { cn } from '@/lib/utils';
import { getReportsForRegistries } from '@/lib/reports/reportRegistry';
import { orderReportPhases, type ShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import type { ReportDefinition, ReportPhase } from '@/lib/reports/types';
import { getShowHomeHref } from '@/features/show-map/cockpit/cockpitRoutes';

import type { ReportPrintChip } from './buildReportPrintChips';
import {
  REPORT_WHY,
  REPORTS_ALSO_ON_SHOW_DESK,
  describeReportAction,
  reportCardName,
  reportMatchesSearch,
  describeReportScope,
} from './reportCardCopy';
import { getScopedRegistryIds, type TrialReportOption } from './reportScopedRegistries';

/**
 * The heading and one-line description for each phase. `Record<ReportPhase, …>` is
 * the exhaustiveness guard the picker's label map carried: adding a phase to the
 * `ReportPhase` union without extending this fails TypeScript, which prevents the
 * kind of silent omission that hid Financial + Statistics for several weeks (fixed
 * 2026-04-26).
 *
 * The render iterates this object's own keys (see `resolvePhaseOrder`), not a
 * hand-written order array, so a phase cannot be rendered-but-unordered or
 * ordered-but-unlisted.
 */
export const PHASE_COPY: Record<ReportPhase, { label: string }> = {
  before: { label: 'Before the show' },
  during: { label: 'During the show' },
  after: { label: 'After the show' },
  anytime: { label: 'Anytime' },
};

/**
 * Every phase, in the order `orderReportPhases` leaves them for this show.
 * Intersected with `PHASE_COPY`'s keys so the two can never drift: a phase the
 * ordering forgets still renders (at the end), and one `PHASE_COPY` lacks cannot.
 */
export function resolvePhaseOrder(showPhase: ShowTimePhase): ReportPhase[] {
  const known = Object.keys(PHASE_COPY) as ReportPhase[];
  const ordered = orderReportPhases(showPhase).filter(phase => known.includes(phase));
  return [...ordered, ...known.filter(phase => !ordered.includes(phase))];
}

/** Statuses are plain text with a small dot, never a pill: green done, amber warning, grey otherwise. */
const CHIP_DOT: Record<ReportPrintChip['tone'], string> = {
  done: 'bg-success',
  warning: 'bg-warning',
  neutral: 'bg-muted-foreground/50',
};
const CHIP_TEXT: Record<ReportPrintChip['tone'], string> = {
  done: 'text-success',
  warning: 'text-warning',
  neutral: 'text-muted-foreground',
};

interface ReportPhaseSectionsProps {
  reportType: string;
  trialId: string;
  trials: TrialReportOption[];
  showId: string | undefined;
  /**
   * Where the show sits relative to today. Orders the sections nearest-in-time
   * first and puts the "Now" chip on the matching one; `'unknown'` gives the plain
   * before/during/after order with no chip. NOTHING is gated by it.
   */
  showPhase?: ShowTimePhase | undefined;
  /** Print status by report id; a report with no entry shows no status. */
  printChips?: Record<string, ReportPrintChip> | undefined;
  onReportTypeChange: (value: string) => void;
}

function ReportCard({
  report,
  selected,
  chip,
  showId,
  onSelect,
}: {
  report: ReportDefinition;
  selected: boolean;
  chip: ReportPrintChip | undefined;
  showId: string | undefined;
  onSelect: (id: string) => void;
}) {
  const action = describeReportAction(report);
  const ActionIcon = report.pdfOnly ? Download : Printer;
  return (
    <li
      data-testid="report-card"
      data-report-id={report.id}
      className={cn(
        'flex items-center gap-2 border-b px-3 last:border-b-0',
        selected && 'bg-primary/5 shadow-[inset_3px_0_0_var(--primary)]'
      )}
    >
      <div className="min-w-0 flex-1">
        <button
          type="button"
          aria-pressed={selected}
          disabled={!report.enabled}
          onClick={() => onSelect(report.id)}
          className="min-h-11 w-full min-w-0 rounded py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        >
          <span className="block font-medium">
            {reportCardName(report)}
            {!report.enabled ? ' (Coming Soon)' : ''}
          </span>
          <span className="block text-xs text-muted-foreground">
            {describeReportScope(report)}
            <span className="hidden lg:inline"> · {REPORT_WHY[report.id]}</span>
          </span>
        </button>
        {showId && REPORTS_ALSO_ON_SHOW_DESK.has(report.id) && (
          <Link
            to={getShowHomeHref({ showId, state: { selectedDays: [], statuses: [] } })}
            className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
          >
            Also on Show Desk, per class
          </Link>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-0.5 text-xs sm:flex-row sm:items-center sm:gap-3 sm:text-sm">
        {chip && (
          <span
            data-testid="report-card-status"
            className={cn('inline-flex items-center gap-1.5 font-medium', CHIP_TEXT[chip.tone])}
          >
            <span className={cn('h-2 w-2 rounded-full', CHIP_DOT[chip.tone])} aria-hidden="true" />
            {chip.label}
          </span>
        )}
        {/* A label, not a second button: Print and Download live in the controls bar below and
            act on whichever row is selected. A row button named "Print" that only selected
            the row would be a promise the click does not keep. */}
        <span
          data-testid="report-card-action"
          className="inline-flex items-center gap-1.5 text-muted-foreground"
        >
          <ActionIcon className="h-4 w-4" aria-hidden="true" />
          {action}
        </span>
      </div>
    </li>
  );
}

/**
 * The report catalog as one surface of lines, one section per show phase, current phase
 * first. On a laptop every phase is open side by side; on a phone only the current phase
 * (the first one when the show's timing is unknown) is open and the rest fold to one
 * line. Folding is CSS only below `lg`, so every report stays in the document.
 */
export function ReportPhaseSections({
  reportType,
  trialId,
  trials,
  showId,
  showPhase = 'unknown',
  printChips,
  onReportTypeChange,
}: ReportPhaseSectionsProps) {
  // Scope first, then group, so a UKC-only show never sees an AKC form under any
  // heading. A deep-linked out-of-scope report stays listed so the page can show it.
  const [search, setSearch] = useState('');
  const searching = search.trim() !== '';
  const scopedReports = getReportsForRegistries(getScopedRegistryIds(trials, trialId), reportType);
  // The selected report stays listed while she types, so the page never loses what it shows.
  const matchCount = scopedReports.filter(report => reportMatchesSearch(report, search)).length;
  const visibleReports = scopedReports.filter(
    report => report.id === reportType || reportMatchesSearch(report, search)
  );
  const phases = resolvePhaseOrder(showPhase).filter(phase =>
    visibleReports.some(report => report.phase === phase)
  );
  // On a laptop every phase is open and the headings are plain. On a phone the current phase
  // (or the one holding a deep-linked report) starts open; a header opens or closes any phase.
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const selectedPhase = visibleReports.find(report => report.id === reportType)?.phase;
  const currentPhase = phases.find(phase => phase === showPhase) ?? phases[0];
  const [overrides, setOverrides] = useState<ReadonlyMap<ReportPhase, boolean>>(() => new Map());
  const isOpen = (phase: ReportPhase) =>
    isDesktop ||
    searching ||
    (overrides.get(phase) ?? (phase === currentPhase || phase === selectedPhase));
  const toggle = (phase: ReportPhase) =>
    setOverrides(prev => new Map(prev).set(phase, !isOpen(phase)));

  return (
    <div className="mb-6">
      <div className="mb-2">
        <label htmlFor="reports-search" className="sr-only">
          Search reports
        </label>
        <input
          id="reports-search"
          type="search"
          value={search}
          onChange={event => setSearch(event.target.value)}
          placeholder="Search reports (run order, labels, payments...)"
          className="min-h-11 w-full rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        {searching && matchCount === 0 && (
          <p role="status" className="mt-2 text-sm text-muted-foreground">
            No report matches &quot;{search.trim()}&quot;.
          </p>
        )}
      </div>
      <div
        className="grid overflow-hidden rounded-lg border lg:grid-cols-3"
        data-testid="report-phase-sections"
      >
        {phases.map(phase => {
          const headingId = `report-phase-${phase}`;
          const isNow = phase === showPhase;
          const reports = visibleReports.filter(report => report.phase === phase);
          const open = isOpen(phase);
          return (
            <section
              key={phase}
              aria-labelledby={headingId}
              className={cn(
                'border-b last:border-b-0 lg:border-b-0 lg:border-l lg:first:border-l-0',
                phase === 'anytime' && 'lg:col-span-3 lg:border-t lg:border-l-0'
              )}
            >
              <div className="relative flex min-h-11 items-center gap-2 border-b px-3">
                <h2 id={headingId} className="text-base font-semibold">
                  {isDesktop || searching ? (
                    PHASE_COPY[phase].label
                  ) : (
                    // The button's ::after stretches over the whole header row, so the row is the
                    // toggle while the h2 text stays only the phase label.
                    <button
                      type="button"
                      aria-expanded={open}
                      aria-controls={`${headingId}-list`}
                      onClick={() => toggle(phase)}
                      className="text-left after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
                    >
                      {PHASE_COPY[phase].label}
                    </button>
                  )}
                </h2>
                {isNow && <span className="text-xs font-semibold text-primary">Now</span>}
                {!isDesktop && !searching && (
                  <>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {open
                        ? ''
                        : `${reports.length} ${reports.length === 1 ? 'report' : 'reports'}`}
                    </span>
                    <ChevronDown
                      className={cn('h-4 w-4 text-muted-foreground', open && 'rotate-180')}
                      aria-hidden="true"
                    />
                  </>
                )}
              </div>
              <ul
                id={`${headingId}-list`}
                className={cn(
                  !open && 'hidden',
                  phase === 'anytime' && 'lg:grid lg:grid-cols-3 lg:[&>li]:border-b-0'
                )}
              >
                {reports.map(report => (
                  <ReportCard
                    key={report.id}
                    report={report}
                    selected={report.id === reportType}
                    chip={printChips?.[report.id]}
                    showId={showId}
                    onSelect={onReportTypeChange}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
