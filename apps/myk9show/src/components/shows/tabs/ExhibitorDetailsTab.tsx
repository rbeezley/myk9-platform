import type { Show } from '@/types/show-types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { isScentTrialType } from '@/types/template.types';
import { getTrialTimezone } from '@/features/registries';
import { ScheduleSummary } from '@/components/shows/overview/ScheduleSummary';
import { ShowOfficials } from '@/components/shows/overview/ShowOfficials';
import { JudgesList } from '@/components/shows/overview/JudgesList';
import { VenueMap } from '@/components/shows/overview/VenueMap';
import { MoreFromClub } from '@/components/shows/overview/MoreFromClub';
import { ShareEvent } from '@/components/shows/overview/ShareEvent';
import { ShowAccessCodesCard } from '@/components/secretary/ShowAccessCodesCard';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { DetailsSection } from './DetailsSection';
import { ShowTrialsSection } from './ShowTrialsSection';
import { ClassesTab, type ClassInfo } from './ClassesTab';
import type { TrialStats } from './trialStats';

const baseUrl =
  (import.meta.env.VITE_PUBLIC_URL as string | undefined) ??
  (typeof window !== 'undefined' ? window.location.origin : '');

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
 * The exhibitor's Details tab (`docs/archive/plan-entered-exhibitor-show-page.md` phase 5): the venue and
 * premium up front, the rest closed until asked for. `#trials` and `#classes` open and scroll to
 * their section, so an old `?tab=classes` link, "See classes" and "View all classes" still land.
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
  return (
    <div className="space-y-6">
      <VenueMap location={show.location} />
      <PremiumDownloadSection show={show} />
      <div>
        <DetailsSection id="trials" title="Schedule and trials">
          <div className="space-y-6">
            <ScheduleSummary
              showId={show.id}
              canEditSchedule={false}
              compact
              trialZones={new Map(trials.map(t => [t.id, getTrialTimezone(t)]))}
            />
            <ShowTrialsSection trials={trials} showId={show.id} trialStats={trialStats} />
          </div>
        </DetailsSection>
        <DetailsSection id="classes" title="Classes">
          <ClassesTab
            classes={classes}
            showId={show.id}
            userHasEntries={hasUserEntries}
            hideRing={trials.some(t => isScentTrialType(t.trialType))}
          />
        </DetailsSection>
        <DetailsSection title="Judges and officials">
          <div className="space-y-6">
            <ShowOfficials showId={show.id} />
            <JudgesList judges={judges} />
          </div>
        </DetailsSection>
        <DetailsSection title="Refunds and withdrawals">
          <WithdrawalPolicySection showId={show.id} />
        </DetailsSection>
        {/* Judges and stewards see the codes the server projects for them. */}
        {isAuthenticated && (
          <DetailsSection title="Your show access">
            <ShowAccessCodesCard
              showId={show.id}
              showName={show.name}
              canLoadCodes
              emptyText="There are no access codes for you at this show."
            />
          </DetailsSection>
        )}
      </div>
      <ShareEvent
        shareData={{
          title: show.name,
          text: `${show.organization ? `${show.organization} ` : ''}Dog Show in ${show.location} · ${show.clubName}`,
          url: `${baseUrl}/shows/${show.id}`,
        }}
      />
      <MoreFromClub clubId={show.clubId} clubName={show.clubName} currentShowId={show.id} />
    </div>
  );
}
