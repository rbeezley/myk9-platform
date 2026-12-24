import type { Show } from '@/types/show-types';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { ShowOfficials } from '@/components/shows/overview/ShowOfficials';
import { JudgesList } from '@/components/shows/overview/JudgesList';
import { VenueMap } from '@/components/shows/overview/VenueMap';
import { QuickInfoCards } from '@/components/shows/overview/QuickInfoCards';
import { MoreFromClub } from '@/components/shows/overview/MoreFromClub';
import { ShareEvent } from '@/components/shows/overview/ShareEvent';
import { ShowAccessCodesCard } from '@/components/secretary/ShowAccessCodesCard';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { DetailsSection } from './DetailsSection';

const baseUrl =
  (import.meta.env.VITE_PUBLIC_URL as string | undefined) ??
  (typeof window !== 'undefined' ? window.location.origin : '');

interface ExhibitorShowInfoTabProps {
  show: Show;
  isAuthenticated: boolean;
  judges: ShowJudgeAssignment[];
}

/**
 * The exhibitor's Show Info tab (`docs/plan-show-page-four-tabs.md`): venue, premium and the
 * entry facts up front, the rest closed until asked for.
 */
export function ExhibitorShowInfoTab({ show, isAuthenticated, judges }: ExhibitorShowInfoTabProps) {
  return (
    <div className="space-y-6">
      <VenueMap location={show.location} />
      <PremiumDownloadSection show={show} />
      <div className="overflow-hidden rounded-xl border border-border/50 bg-muted/30">
        <QuickInfoCards show={show} showLocation={false} />
      </div>
      <div>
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
