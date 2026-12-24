import type { ReactNode } from 'react';
import type { Trial } from '@/components/trials/types/trial.types';
import { isScentTrialType } from '@/types/template.types';
import { getTrialTimezone } from '@/features/registries';
import { ScheduleSummary } from '@/components/shows/overview/ScheduleSummary';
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

/** Never folds: a link to Classes must find them open, and the tab is for reading both. */
function ScheduleSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="min-h-[44px] content-center text-lg font-semibold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

/**
 * The exhibitor's Schedule tab (`docs/plan-show-page-four-tabs.md`). Classes come first, so a link
 * to them ("See classes", "View all classes") needs only the top of the tab.
 */
export function ExhibitorScheduleTab({
  showId,
  classes,
  trials,
  trialStats,
  hasUserEntries,
}: ExhibitorScheduleTabProps) {
  return (
    <div className="space-y-6">
      <ScheduleSection title="Classes">
        <ClassesTab
          classes={classes}
          showId={showId}
          userHasEntries={hasUserEntries}
          hideRing={trials.some(t => isScentTrialType(t.trialType))}
        />
      </ScheduleSection>
      <ScheduleSection title="Schedule and trials">
        <div className="space-y-6">
          <ScheduleSummary
            showId={showId}
            canEditSchedule={false}
            compact
            trialZones={new Map(trials.map(t => [t.id, getTrialTimezone(t)]))}
          />
          <ShowTrialsSection trials={trials} showId={showId} trialStats={trialStats} />
        </div>
      </ScheduleSection>
    </div>
  );
}
