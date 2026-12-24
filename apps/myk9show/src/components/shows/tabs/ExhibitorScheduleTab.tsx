import { useLocation } from 'react-router-dom';
import type { Trial } from '@/components/trials/types/trial.types';
import { isScentTrialType } from '@/types/template.types';
import { getTrialTimezone } from '@/features/registries';
import { ScheduleSummary } from '@/components/shows/overview/ScheduleSummary';
import { DetailsSection } from './DetailsSection';
import { ShowTrialsSection } from './ShowTrialsSection';
import { ClassesTab, type ClassInfo } from './ClassesTab';
import type { TrialStats } from './trialStats';

interface ExhibitorScheduleTabProps {
  showId: string;
  classes: ClassInfo[];
  trials: Trial[];
  trialStats: Record<string, TrialStats>;
  hasUserEntries: boolean;
}

/**
 * The exhibitor's Schedule tab (`docs/plan-show-page-four-tabs.md`). `#trials` and `#classes`
 * scroll to their section, so "See classes" and "View all classes" still land.
 */
export function ExhibitorScheduleTab({
  showId,
  classes,
  trials,
  trialStats,
  hasUserEntries,
}: ExhibitorScheduleTabProps) {
  const { hash } = useLocation();
  return (
    <div>
      {/* Folded for a link to Classes: the schedule loads late and would push them off screen. */}
      <DetailsSection id="trials" title="Schedule and trials" defaultOpen={hash !== '#classes'}>
        <div className="space-y-6">
          <ScheduleSummary
            showId={showId}
            canEditSchedule={false}
            compact
            trialZones={new Map(trials.map(t => [t.id, getTrialTimezone(t)]))}
          />
          <ShowTrialsSection trials={trials} showId={showId} trialStats={trialStats} />
        </div>
      </DetailsSection>
      <DetailsSection id="classes" title="Classes" defaultOpen>
        <ClassesTab
          classes={classes}
          showId={showId}
          userHasEntries={hasUserEntries}
          hideRing={trials.some(t => isScentTrialType(t.trialType))}
        />
      </DetailsSection>
    </div>
  );
}
