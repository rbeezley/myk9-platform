import { useLocation, useNavigate } from 'react-router-dom';
import type { Trial } from '@/components/trials/types/trial.types';
import { isScentTrialType } from '@/types/template.types';
import { getTrialTimezone } from '@/features/registries';
import { ViewSwitch } from '@/components/common/ViewSwitch';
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

type ScheduleView = 'classes' | 'trials';

const VIEWS: readonly { id: ScheduleView; label: string }[] = [
  { id: 'classes', label: 'Classes' },
  { id: 'trials', label: 'Trials' },
];

/**
 * The exhibitor's Schedule tab (`docs/plan-show-page-four-tabs.md`): the classes, or the trials.
 * The address says which (`#classes`, `#trials`), so a link shows exactly what it names with no
 * scrolling past anything, and following one to Classes starts them unfiltered.
 */
export function ExhibitorScheduleTab({
  showId,
  classes,
  trials,
  trialStats,
  hasUserEntries,
}: ExhibitorScheduleTabProps) {
  const { hash, key, search } = useLocation();
  const navigate = useNavigate();
  const view: ScheduleView = hash === '#trials' ? 'trials' : 'classes';

  return (
    <div className="space-y-4">
      <ViewSwitch
        label="What to show on the schedule"
        options={VIEWS}
        value={view}
        onChange={next => {
          // Pressing the chosen view again must not start the class filters over.
          if (next !== view) navigate({ search, hash: `#${next}` }, { replace: true });
        }}
      />
      {view === 'classes' ? (
        <ClassesTab
          // A new link to Classes starts them over, so a filter cannot hide what it promised.
          key={hash === '#classes' ? key : 'classes'}
          classes={classes}
          showId={showId}
          userHasEntries={hasUserEntries}
          hideRing={trials.some(t => isScentTrialType(t.trialType))}
        />
      ) : (
        <div className="space-y-6">
          <ScheduleSummary
            showId={showId}
            canEditSchedule={false}
            compact
            trialZones={new Map(trials.map(t => [t.id, getTrialTimezone(t)]))}
          />
          <ShowTrialsSection trials={trials} showId={showId} trialStats={trialStats} />
        </div>
      )}
    </div>
  );
}
