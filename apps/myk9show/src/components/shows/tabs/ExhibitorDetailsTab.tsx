import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import type { Show } from '@/types/show-types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { isScentTrialType } from '@/types/template.types';
import { ShowOverviewTab } from './ShowOverviewTab';
import { ShowTrialsSection } from './ShowTrialsSection';
import { ClassesTab, type ClassInfo } from './ClassesTab';
import type { TrialStats } from './trialStats';

interface ExhibitorDetailsTabProps {
  show: Show;
  isAuthenticated: boolean;
  judges: ShowJudgeAssignment[];
  classes: ClassInfo[];
  trials: Trial[];
  trialStats: Record<string, TrialStats>;
  hasUserEntries: boolean;
}

/**
 * The exhibitor's Details tab: what the retired Overview, Trials and Classes tabs
 * held, as sections of one page (`docs/plan-one-show-page.md` phase 1b). `#trials`
 * and `#classes` scroll to their section, so an old `?tab=classes` link, "See
 * classes" and "View all classes" land where they used to.
 */
export function ExhibitorDetailsTab({
  show,
  isAuthenticated,
  judges,
  classes,
  trials,
  trialStats,
  hasUserEntries,
}: ExhibitorDetailsTabProps) {
  const { hash, key } = useLocation();
  useEffect(() => {
    if (hash !== '#classes' && hash !== '#trials') return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
  }, [hash, key]);

  return (
    <div className="space-y-6">
      <ShowOverviewTab
        show={show}
        isAuthenticated={isAuthenticated}
        judges={judges}
        classes={classes}
        omitClassesSummary
      />
      <ShowTrialsSection trials={trials} showId={show.id} trialStats={trialStats} />
      <section
        id="classes"
        className="scroll-mt-24 space-y-3"
        aria-labelledby="show-classes-heading"
      >
        <h2 id="show-classes-heading" className="text-lg font-semibold text-foreground">
          Classes
        </h2>
        <ClassesTab
          classes={classes}
          showId={show.id}
          userHasEntries={hasUserEntries}
          hideRing={trials.some(t => isScentTrialType(t.trialType))}
        />
      </section>
    </div>
  );
}
