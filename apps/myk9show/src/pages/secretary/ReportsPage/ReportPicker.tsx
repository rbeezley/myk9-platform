import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Star } from 'lucide-react';

import { cn } from '@/lib/utils';
import { getReportsForRegistries } from '@/lib/reports/reportRegistry';
import { BEFORE_TRIAL_PACKET_REPORT_ID } from '@/lib/reports/beforeTrialPacketReport';
import type { ShowTimePhase } from '@/lib/reports/reportPhaseOrder';
import type { ReportDefinition } from '@/lib/reports/types';

import type { ReportPrintChip } from './buildReportPrintChips';
import { reportCardName, reportMatchesSearch } from './reportCardCopy';
import { buildReportPickerModel, isInMoreReports, type PickerGroup } from './reportPickerModel';
import { getScopedRegistryIds, type TrialReportOption } from './reportScopedRegistries';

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

/** A second view lives inside this report's panel; the row says so, so it can be found. */
const ROW_HINT: Record<string, string> = {
  'financial-report': 'Also: Trial entries and fees',
  [BEFORE_TRIAL_PACKET_REPORT_ID]:
    'Judge, check-in and score sheets by trial. Your emergency backup',
};

export interface ReportPickerProps {
  reportType: string;
  trialId: string;
  trials: TrialReportOption[];
  /** Puts a quiet "Now" label on the matching group. Never reorders and never gates. */
  showPhase?: ShowTimePhase | undefined;
  printChips?: Record<string, ReportPrintChip> | undefined;
  favoriteIds: ReadonlySet<string>;
  onToggleFavorite: (reportId: string) => void;
  onSelect: (reportId: string) => void;
}

function ReportRow({
  report,
  selected,
  chip,
  favorite,
  onSelect,
  onToggleFavorite,
}: {
  report: ReportDefinition;
  selected: boolean;
  chip: ReportPrintChip | undefined;
  favorite: boolean;
  onSelect: (id: string) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const name = reportCardName(report);
  const hint = ROW_HINT[report.id];
  return (
    <li
      data-testid="report-card"
      data-report-id={report.id}
      className={cn(
        // With enlarged text the status and star drop under the name rather than push it off
        // the screen (MYK9-3342).
        'flex flex-wrap items-center gap-1 rounded-md pl-3',
        selected && 'bg-primary/10 shadow-[inset_3px_0_0_var(--primary)]'
      )}
    >
      <button
        type="button"
        // The open report, announced as the current item. Not a toggle, so no aria-pressed.
        aria-current={selected ? 'true' : undefined}
        data-report-open
        disabled={!report.enabled}
        onClick={() => onSelect(report.id)}
        className="flex min-h-11 min-w-0 flex-1 basis-16 items-start gap-2 rounded py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        {/* Every row keeps this slot, so names line up whether or not a row is open. */}
        <span
          className="mt-0.5 flex h-5 w-4 shrink-0 items-center justify-center"
          aria-hidden="true"
        >
          {selected && <Check className="h-4 w-4 text-primary" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className={cn('block', selected && 'font-semibold')}>
            {name}
            {!report.enabled ? ' (Coming Soon)' : ''}
          </span>
          {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
        </span>
        {/* It opens a list of trials, not a preview: on a phone, say there is more behind it. */}
        {report.id === BEFORE_TRIAL_PACKET_REPORT_ID && (
          <ChevronRight className="h-5 w-5 shrink-0 self-center lg:hidden" aria-hidden="true" />
        )}
      </button>
      {/* Beside the row's button, not inside it, so the row is named by its report alone. */}
      {chip && (
        <span
          data-testid="report-card-status"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 text-xs font-medium',
            CHIP_TEXT[chip.tone]
          )}
        >
          <span className={cn('h-2 w-2 rounded-full', CHIP_DOT[chip.tone])} aria-hidden="true" />
          {chip.label}
        </span>
      )}
      <button
        type="button"
        aria-pressed={favorite}
        aria-label={favorite ? `Remove ${name} from favorites` : `Add ${name} to favorites`}
        onClick={() => onToggleFavorite(report.id)}
        className={cn(
          'inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          favorite ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
        )}
      >
        <Star className={cn('h-5 w-5', favorite && 'fill-current')} aria-hidden="true" />
      </button>
    </li>
  );
}

/**
 * MYK9-3251: the Reports picker. A search box, an All reports / My favorites switch, the
 * everyday list in stable groups, and every other eligible report behind one "More reports"
 * group. Search always covers the whole eligible library, collapsed reports included, and lists
 * each match once. Registry scoping comes first, so search never surfaces a report this show
 * cannot use; a deep-linked out-of-scope report stays listed so the page can show it.
 */
export function ReportPicker({
  reportType,
  trialId,
  trials,
  showPhase = 'unknown',
  printChips,
  favoriteIds,
  onToggleFavorite,
  onSelect,
}: ReportPickerProps) {
  const [search, setSearch] = useState('');
  const [view, setView] = useState<'all' | 'favorites'>('all');
  const [moreOverride, setMoreOverride] = useState<boolean | null>(null);

  const registryIds = getScopedRegistryIds(trials, trialId);
  const registryKey = registryIds?.join(',');
  // Only reports this show can use feed the groups, search, favorites and the count. A
  // deep-linked report from another registry stays reachable as its own row, and nowhere else.
  const model = useMemo(
    () => buildReportPickerModel(getReportsForRegistries(registryIds), showPhase),
    // registryIds is a fresh array each render; registryKey is its contents.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [registryKey, showPhase]
  );
  const retainedForeign = model.canonical.some(report => report.id === reportType)
    ? undefined
    : getReportsForRegistries(registryIds, reportType).find(report => report.id === reportType);
  const searching = search.trim() !== '';
  const matches = searching
    ? model.canonical.filter(report => reportMatchesSearch(report, search))
    : [];
  const favorites = model.canonical.filter(report => favoriteIds.has(report.id));
  // A deep link or search pick inside "More reports" opens it, until she closes it herself.
  const moreOpen = moreOverride ?? isInMoreReports(model, reportType);

  const row = (report: ReportDefinition) => (
    <ReportRow
      key={report.id}
      report={report}
      selected={report.id === reportType}
      chip={printChips?.[report.id]}
      favorite={favoriteIds.has(report.id)}
      onSelect={onSelect}
      onToggleFavorite={onToggleFavorite}
    />
  );
  const group = (g: PickerGroup, headingLevel: 'h2' | 'h3') => {
    const Heading = headingLevel;
    const headingId = `report-group-${g.id}`;
    return (
      <section key={g.id} aria-labelledby={headingId} data-testid="report-group">
        <div className="mt-3 flex flex-wrap items-center gap-2 px-3">
          <Heading
            id={headingId}
            className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
          >
            {g.label}
          </Heading>
          {g.isNow && (
            <span className="rounded-full bg-muted px-2 text-xs font-semibold text-primary">
              Now
            </span>
          )}
        </div>
        <ul className="mt-1">{g.reports.map(row)}</ul>
      </section>
    );
  };

  return (
    <div className="rounded-lg border p-2" data-testid="report-picker">
      <label htmlFor="reports-search" className="sr-only">
        Search all reports
      </label>
      <input
        id="reports-search"
        type="search"
        value={search}
        onChange={event => setSearch(event.target.value)}
        placeholder="Search all reports"
        className="min-h-11 w-full rounded-md border bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {!searching && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Which reports to list">
          {(['all', 'favorites'] as const).map(option => (
            <button
              key={option}
              type="button"
              aria-pressed={view === option}
              onClick={() => setView(option)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                view === option
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {option === 'all' ? 'All reports' : `My favorites (${favorites.length})`}
            </button>
          ))}
        </div>
      )}

      {searching && (
        <div className="mt-2">
          {matches.length === 0 ? (
            <p role="status" className="px-3 py-2 text-sm text-muted-foreground">
              No report matches &quot;{search.trim()}&quot;.
            </p>
          ) : (
            <ul aria-label="Matching reports">{matches.map(row)}</ul>
          )}
        </div>
      )}

      {!searching && view === 'favorites' && (
        <div className="mt-2">
          {favorites.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              {favoriteIds.size > 0
                ? 'None of your favorites apply to this show. Tap the star beside a report to add it here.'
                : 'No favorites yet. Tap the star beside a report to add it here.'}
            </p>
          ) : (
            <ul aria-label="My favorites">{favorites.map(row)}</ul>
          )}
        </div>
      )}

      {!searching && view === 'all' && (
        <div data-testid="report-phase-sections">
          {retainedForeign && (
            <section aria-labelledby="report-group-retained" data-testid="report-group">
              <h2
                id="report-group-retained"
                className="mt-3 px-3 text-xs font-bold uppercase tracking-wide text-muted-foreground"
              >
                Opened from a link
              </h2>
              <ul className="mt-1">{row(retainedForeign)}</ul>
            </section>
          )}
          {model.everyday.map(g => group(g, 'h2'))}
          {model.moreCount > 0 && (
            <div className="mt-3 border-t pt-1">
              <button
                type="button"
                aria-expanded={moreOpen}
                aria-controls="report-more-groups"
                onClick={() => setMoreOverride(!moreOpen)}
                className="flex min-h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {model.moreLabel}
                <ChevronDown
                  className={cn('h-4 w-4', moreOpen && 'rotate-180')}
                  aria-hidden="true"
                />
              </button>
              <div id="report-more-groups" className={cn(!moreOpen && 'hidden')}>
                {model.more.map(g => group(g, 'h3'))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
