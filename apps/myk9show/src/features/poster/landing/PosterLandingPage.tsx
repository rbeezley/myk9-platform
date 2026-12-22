import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeSection } from '@/features/_shared/landing/RecordingFeeSection';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { showEntryWindow } from '@/features/_shared/landing/entryWindowContext';
import { listedEntryFee } from '@/components/shows/overview/quickInfoLabels';
import { formatFee } from '@/utils/format';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { posterSpacing } from '../tokens';
import {
  DEFAULT_CLUB_COLOR,
  ensurePosterPageFontsLoaded,
  PAPER,
  pagePalette,
  POSTER_MONO_FAMILY,
} from './pageTheme';
import { usePosterLandingData } from './usePosterLandingData';
import { StickyNav } from './sections/StickyNav';
import { HeroBlock } from './sections/HeroBlock';
import { WelcomeSection } from './sections/WelcomeSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { JudgesSection } from './sections/JudgesSection';
import { RosterSection } from './sections/RosterSection';
import { OnTheDaySection } from './sections/OnTheDaySection';
import { PlanSection } from './sections/PlanSection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalCtaSection } from './sections/FinalCtaSection';
import { PosterFooter } from './sections/PosterFooter';
import '../poster.css';
import './posterPage.css';

interface PosterLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Poster-style public trial landing page. Renders when `getShowStyle(show) === 'poster'`.
 * MYK9-3366 Poster D: a framed vintage sporting bill in the club's color (the show's accent,
 * else the club's), then the show's facts section by section.
 */
// MYK9-2041: the shared policy and premium sections take the page's column, like
// the sections around them; the class alone sets padding only on narrow screens.
const SHARED_SECTION_STYLE = {
  maxWidth: posterSpacing.contentMax,
  margin: '0 auto',
  padding: `${posterSpacing.sectionPaddingY}px ${posterSpacing.pageGutterX}px`,
} as const;

export function PosterLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: PosterLandingPageProps) {
  useEffect(() => {
    ensurePosterPageFontsLoaded();
  }, []);

  const data = usePosterLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  const theme = clubTheme(show?.accentColor, DEFAULT_CLUB_COLOR, PAPER);
  const themeVars = {
    '--po-club': theme.fill,
    '--po-on-club': theme.onFill,
    '--po-club-ink': theme.ink,
    color: pagePalette.ink,
  } as CSSProperties;

  // The price a new entry pays today, as the browse card and the wizard have it (MYK9-3179): an
  // ended early discount must not stay on the bill.
  const todayFee = show ? listedEntryFee(show, showEntryWindow(show)) : null;
  const heroFee =
    todayFee === null
      ? data.fees[0]
      : { label: 'Entry', amount: formatFee(todayFee), sub: 'per dog, per trial' };

  // The strip offers Enter only once the hero's button has scrolled off the top.
  const enterRef = useRef<HTMLAnchorElement>(null);
  const [enterScrolledAway, setEnterScrolledAway] = useState(false);
  useEffect(() => {
    const button = enterRef.current;
    if (!button || typeof IntersectionObserver === 'undefined') return undefined;
    // The bottom margin counts everything below the fold as in view, so a jump from above the
    // button to past it still reports.
    const observer = new IntersectionObserver(
      ([entry]) => setEnterScrolledAway(!entry!.isIntersecting),
      { rootMargin: '0px 0px 1000000px 0px' }
    );
    observer.observe(button);
    return () => observer.disconnect();
  }, [canEnterOnline]);

  const navLinks = [
    { href: '#particulars', label: 'Facts' },
    ...(data.judges.length > 0 ? [{ href: '#judges', label: 'Judges' }] : []),
    ...(classesHref ? [{ href: classesHref, label: 'Classes' }] : []),
    ...(data.accommodations.length > 0 ? [{ href: '#plan', label: 'Where to stay' }] : []),
    ...(data.secretaryName || data.officers.length > 0
      ? [{ href: '#who', label: 'Contacts' }]
      : []),
  ];

  return (
    <div data-poster data-poster-page style={themeVars}>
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

      <StickyNav
        links={navLinks}
        entryWizardUrl={data.entryWizardUrl}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
        showCta={enterScrolledAway}
      />

      <HeroBlock
        clubName={data.clubName}
        logoUrl={show?.logoUrl}
        showName={data.showName}
        showSubtitle={data.showSubtitle}
        trialStartDate={data.trialStartDate}
        trialEndDate={data.trialEndDate}
        venueCity={data.venueCity}
        venueLine={data.venueName ?? data.venueAddress}
        fee={heroFee}
        entryCloseDate={data.entryCloseDate}
        entryWindow={data.entryWindow}
        timezone={data.timezone}
        entryCount={data.entryCount}
        entryLimit={data.entryLimit}
        coverImageUrl={data.coverImageUrl}
        entryWizardUrl={data.entryWizardUrl}
        classesHref={classesHref}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
        enterRef={enterRef}
      />

      <main>
        <WelcomeSection welcomeText={data.welcomeText} trialChairName={data.trialChairName} />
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
        />
        <WithdrawalPolicySection
          showId={show?.id}
          className="po-section"
          style={SHARED_SECTION_STYLE}
        />
        <RecordingFeeSection
          statement={data.recordingFee}
          className="po-section"
          style={SHARED_SECTION_STYLE}
        />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="po-section"
          style={SHARED_SECTION_STYLE}
        />
        <PremiumDownloadSection show={show} className="po-section" style={SHARED_SECTION_STYLE} />
        <JudgesSection judges={data.judges} trialsCount={data.trials.length} />
        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          pastShow={data.rosterIsFinal}
        />
        <OnTheDaySection
          items={data.onTheDay}
          hospitalityNotes={data.hospitalityNotes}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
        />
        <PlanSection accommodations={data.accommodations} />
        <OfficersSection
          officers={data.officers}
          secretaryName={data.secretaryName}
          secretaryEmail={data.secretaryEmail}
        />
        <div className="po-classes">
          <OfferedClassesSection show={show} className="po-section" />
        </div>

        <FinalCtaSection
          classesHref={classesHref}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
      </main>

      <PosterFooter
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        licenseLanguage={data.licenseLanguage}
        venueAddress={data.venueAddress}
        secretaryName={data.secretaryName}
        secretaryEmail={data.secretaryEmail}
      />

      {/* MYK9-633: last child, after the footer — see StickyEntryCtaBar's
          doc comment for why placement matters. */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        label="Enter this show"
        surface={{
          background: pagePalette.ink,
          buttonBackground: 'var(--po-club)',
          buttonColor: 'var(--po-on-club)',
          fontFamily: POSTER_MONO_FAMILY,
          fontWeight: 600,
          fontSize: 18,
        }}
      />
    </div>
  );
}
