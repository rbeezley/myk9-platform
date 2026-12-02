import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { useEffect } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeSection } from '@/features/_shared/landing/RecordingFeeSection';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { useEntryCloseCountdown } from '@/features/_shared/hooks/useCountdown';
import { ensureBannerFontsLoaded, BANNER_DISPLAY_FAMILY } from '../fonts';
import { useBannerLandingData } from './useBannerLandingData';
import { bannerColors, bannerSpacing } from '../tokens';
import { FlagMasthead } from './sections/FlagMasthead';
import { StickyNav } from './sections/StickyNav';
import { WelcomeSection } from './sections/WelcomeSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { JudgesSection } from './sections/JudgesSection';
import { RosterSection } from './sections/RosterSection';
import { PlanSection } from './sections/PlanSection';
import { OnTheDaySection } from './sections/OnTheDaySection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalFlagBand } from './sections/FinalFlagBand';
import { BannerFooter } from './sections/BannerFooter';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import '../banner.css';

interface BannerLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Banner-style public trial landing page. Renders when
 * `getShowStyle(show) === 'banner'`.
 *
 * Sets the per-club flag color on the `[data-banner]` root via three CSS
 * vars so descendant elements can read them without prop-drilling. The
 * `useBannerBrandColor` hook does the math; the bundle is also passed
 * through component props for sections that need it inline (FlagBar
 * background, gradient bar fill, etc).
 */
// MYK9-2041: the shared policy and premium sections take the page's column, like
// the sections around them; the class alone sets padding only on narrow screens.
const SHARED_SECTION_STYLE = {
  maxWidth: bannerSpacing.contentMax,
  margin: '0 auto',
  padding: `${bannerSpacing.sectionPaddingY}px ${bannerSpacing.pageGutterX}px`,
} as const;

export function BannerLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: BannerLandingPageProps) {
  useEffect(() => {
    ensureBannerFontsLoaded();
  }, []);

  const data = useBannerLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const { brandColors } = data;
  const entryCountdown = useEntryCloseCountdown(
    data.entryCloseDate,
    data.timezone,
    data.entryWindow
  );
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  return (
    <div
      data-banner
      className="min-h-screen"
      style={
        {
          background: 'var(--bn-paper, #fafaf8)',
          color: 'var(--bn-ink, #111111)',
          ['--bn-flag' as string]: brandColors.flag,
          ['--bn-flag-text' as string]: brandColors.flagText,
          ['--bn-flag-deep' as string]: brandColors.flagDeep,
          ['--bn-flag-bright' as string]: brandColors.flagBright,
          ['--bn-text-on-flag' as string]: brandColors.textOnFlag,
        } as React.CSSProperties
      }
    >
      <title>
        {data.showName} · {data.clubName}
      </title>
      <meta
        name="description"
        content={data.welcomeText ?? `${data.showName} — ${data.showSubtitle}`}
      />
      <meta property="og:title" content={`${data.showName} · ${data.clubName}`} />
      <meta property="og:description" content={data.showSubtitle} />
      <meta property="og:type" content="event" />
      <meta property="og:url" content={typeof window !== 'undefined' ? window.location.href : ''} />
      <meta name="twitter:card" content="summary" />

      <FlagMasthead
        brandColors={brandColors}
        showName={data.showName}
        showSubtitle={data.showSubtitle}
        clubName={data.clubName}
        trialStartDate={data.trialStartDate}
        trialEndDate={data.trialEndDate}
        entryCloseDate={data.entryCloseDate}
        entryWindow={data.entryWindow}
        entryLimit={data.entryLimit}
        venueName={data.venueName}
        venueCity={data.venueCity}
        venueAddress={data.venueAddress}
        timezone={data.timezone}
        classesHref={classesHref}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
      />

      <StickyNav
        entryWizardUrl={data.entryWizardUrl}
        entryCount={data.entryCount}
        entryLimit={data.entryLimit}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
      />

      <main>
        <WelcomeSection
          welcomeText={data.welcomeText}
          trialChairName={data.trialChairName}
          flagText={brandColors.flagText}
        />
        <ParticularsSection
          licenseLanguage={data.licenseLanguage}
          entryOpenDate={data.entryOpenDate}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          confirmationDate={data.confirmationDate}
          entryLimit={data.entryLimit}
          fees={data.fees}
          trialsCount={data.trials.length}
          timezone={data.timezone}
          flag={brandColors.flag}
          flagText={brandColors.flagText}
        />
        <WithdrawalPolicySection
          showId={show?.id}
          className="bn-section"
          style={SHARED_SECTION_STYLE}
        />
        <RecordingFeeSection
          statement={data.recordingFee}
          className="bn-section"
          style={SHARED_SECTION_STYLE}
        />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="bn-section"
          style={SHARED_SECTION_STYLE}
        />
        <PremiumDownloadSection show={show} className="bn-section" style={SHARED_SECTION_STYLE} />
        <JudgesSection
          judges={data.judges}
          trialsCount={data.trials.length}
          flagText={brandColors.flagText}
        />
        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          flag={brandColors.flag}
          flagText={brandColors.flagText}
          flagBright={brandColors.flagBright}
          pastShow={data.showHasHappened}
        />
        <PlanSection accommodations={data.accommodations} flagText={brandColors.flagText} />
        <OnTheDaySection
          items={data.onTheDay}
          hospitalityNotes={data.hospitalityNotes}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
          flagText={brandColors.flagText}
        />
        <OfficersSection
          officers={data.officers}
          secretaryName={data.secretaryName}
          secretaryEmail={data.secretaryEmail}
          flagText={brandColors.flagText}
        />
        <OfferedClassesSection show={show} className="bn-section" />

        <FinalFlagBand
          brandColors={brandColors}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
      </main>

      <BannerFooter
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        licenseLanguage={data.licenseLanguage}
        venueAddress={data.venueAddress}
      />

      {/* MYK9-633: last child, after the footer — see StickyEntryCtaBar's
          doc comment for why placement matters. */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        surface={{
          background: bannerColors.ink,
          buttonBackground: bannerColors.paper,
          buttonColor: bannerColors.ink,
          fontFamily: BANNER_DISPLAY_FAMILY,
          fontWeight: 800,
          fontSize: 14,
        }}
      />
    </div>
  );
}
