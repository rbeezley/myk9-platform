import { useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import type { Trial } from '@/components/trials/types/trial.types';
import { getTrialRegistry, getTrialTimezone } from '@/features/registries';
import { ScheduleSummary } from '@/components/shows/overview/ScheduleSummary';
import { ShowTrialsSection } from './ShowTrialsSection';
import type { ClassInfo } from './classInfo';
import { ScheduleList } from './schedule/ScheduleList';
import { useDogNamesByClass } from './schedule/useDogNamesByClass';
import type { SubmittedEntryDbRow } from '@/features/exhibitor-entry/submittedEntryProjection';
import type { TrialStats } from './trialStats';

interface ExhibitorScheduleTabProps {
  showId: string;
  classes: ClassInfo[];
  trials: Trial[];
  trialStats: Record<string, TrialStats>;
  hasUserEntries: boolean;
  entryRows: readonly SubmittedEntryDbRow[];
}

/**
 * The exhibitor's Schedule tab (`docs/plan-show-page-four-tabs.md`): the classes, or the trials.
 * The address says which (`#trials`; anything else is the classes), so a link shows exactly what it
 * names, and following one to the classes starts them over so no filter hides what it promised.
 */
export function ExhibitorScheduleTab({
  showId,
  classes,
  trials,
  trialStats,
  hasUserEntries,
  entryRows,
}: ExhibitorScheduleTabProps) {
  const { hash, key, search } = useLocation();
  const dogNamesByClassId = useDogNamesByClass(entryRows);
  const registryOf = useMemo(() => {
    const byTrial = new Map(trials.map(t => [t.id, getTrialRegistry(t).id]));
    return (trialId: string) => byTrial.get(trialId) ?? 'AKC';
  }, [trials]);

  if (hash !== '#trials') {
    return (
      <ScheduleList
        key={hash === '#classes' ? key : 'classes'}
        showId={showId}
        classes={classes}
        hasUserEntries={hasUserEntries}
        dogNamesByClassId={dogNamesByClassId}
        registryOf={registryOf}
      />
    );
  }

  return (
    <div className="space-y-6">
      <Link
        to={{ search, hash: '#classes' }}
        replace
        className="inline-flex min-h-11 items-center text-sm font-semibold text-primary"
      >
        <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        All classes
      </Link>
      <ScheduleSummary
        showId={showId}
        canEditSchedule={false}
        compact
        trialZones={new Map(trials.map(t => [t.id, getTrialTimezone(t)]))}
      />
      <ShowTrialsSection trials={trials} showId={showId} trialStats={trialStats} />
    </div>
  );
}
