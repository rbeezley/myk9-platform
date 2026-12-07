import { Link } from 'react-router-dom';
import { deriveTrialStatusKey, formatTrialLabel } from '@myk9/core';
import { StatusBadge } from '@/components/status';
import type { Trial } from '@/components/trials/types/trial.types';
import { formatTrialTypeLabel } from '@/types/template.types';
import { parseLocalDateString } from '@/utils/dateLocal';
import type { TrialStats } from './trialStats';

const EMPTY_STATS: TrialStats = {
  classCount: 0,
  entryCount: 0,
  completedClasses: 0,
  hasStarted: false,
};

function dateLabel(dateStr: string): string {
  const date = parseLocalDateString(dateStr);
  if (!date) return 'Date not set';
  return date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

interface ShowTrialsSectionProps {
  trials: Trial[];
  showId: string;
  trialStats: Record<string, TrialStats>;
}

/**
 * The trials of a show, one linked row each, in the exhibitor's Details tab
 * (`docs/plan-one-show-page.md` phase 1b). It carries the facts the retired Trials
 * tab alone showed: start time, type, status, scoring progress, and class and
 * entry totals. A manager's trial list is the show home's schedule, so this only
 * reads and links to the read-only trial page.
 */
export function ShowTrialsSection({ trials, showId, trialStats }: ShowTrialsSectionProps) {
  const ordered = [...trials].sort(
    (a, b) =>
      a.trialDate.localeCompare(b.trialDate) ||
      String(a.trialNumber).localeCompare(String(b.trialNumber), undefined, { numeric: true })
  );

  return (
    <section
      id="trials"
      className="scroll-mt-24 rounded-lg border bg-card p-4 shadow-sm"
      aria-labelledby="show-trials-heading"
    >
      <h2 id="show-trials-heading" className="text-lg font-semibold text-foreground">
        Trials
      </h2>
      {ordered.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          No trials have been created for this show yet.
        </p>
      ) : (
        <ul className="mt-3 divide-y">
          {ordered.map(trial => {
            const stats = trialStats[trial.id] ?? EMPTY_STATS;
            const name = formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber });
            const facts = [
              trial.trialType ? formatTrialTypeLabel(trial.trialType) : null,
              trial.plannedStartTime ? `Starts ${trial.plannedStartTime}` : null,
              `${stats.classCount} ${stats.classCount === 1 ? 'class' : 'classes'}`,
              stats.entryCount === null
                ? 'entries unavailable'
                : `${stats.entryCount} ${stats.entryCount === 1 ? 'entry' : 'entries'}`,
              stats.completedClasses > 0
                ? `${stats.completedClasses}/${stats.classCount} scored`
                : null,
            ].filter((fact): fact is string => fact !== null);
            return (
              <li key={trial.id} className="py-3">
                <Link
                  to={`/shows/${showId}/trials/${trial.id}`}
                  className="flex min-h-[44px] flex-col gap-1 rounded-md hover:bg-muted/50 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                >
                  <span>
                    <span className="block font-medium text-foreground">{name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {dateLabel(trial.trialDate)}
                      {facts.length > 0 ? ` · ${facts.join(' · ')}` : ''}
                    </span>
                  </span>
                  <StatusBadge
                    family="trial"
                    status={deriveTrialStatusKey({
                      trialStatus: trial.status,
                      classCount: stats.classCount,
                      completedCount: stats.completedClasses,
                      hasStarted: stats.hasStarted,
                    })}
                    className="w-fit text-xs"
                    variant="outline"
                  />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
