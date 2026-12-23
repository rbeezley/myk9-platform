import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { useEffect, type CSSProperties } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeSection } from '@/features/_shared/landing/RecordingFeeSection';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { buildOfferedClasses } from '@/features/_shared/landing/offeredClasses';
import { formatVenueAddress } from '@/utils/venueMaps';
import { heroFacts, judgesByTrial } from '@/features/_shared/landing/heroFacts';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { useScrolledUnder } from '@/features/_shared/hooks/useScrolledUnder';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { ensureHeritageFontsLoaded } from '../fonts';
import { useHeritageLandingData } from './useHeritageLandingData';
import { StickyNav } from './sections/StickyNav';
import { HeroBlock } from './sections/HeroBlock';
import { WelcomeSection } from './sections/WelcomeSection';
import { JudgesSection } from './sections/JudgesSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { RosterSection } from './sections/RosterSection';
import { PlanSection } from './sections/PlanSection';
import { OnTheDaySection } from './sections/OnTheDaySection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalCtaBand } from './sections/FinalCtaBand';
import { HeritageFooter } from './sections/HeritageFooter';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { heritageColors } from '../tokens';
import '../heritage.css';

interface HeritageLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Heritage-style public show landing page. ShowDetailsPage dispatches it through
 * the styled landing registry when `getShowStyle(show) === 'heritage'`.
 *
 * data-heritage on the root element scopes all .hl-* CSS rules (heritage.css).
 */
export function HeritageLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: HeritageLandingPageProps) {
  // Lazy-load Heritage fonts on first render — preconnect + <link> injected once.
  useEffect(() => {
    ensureHeritageFontsLoaded();
  }, []);

  const data = useHeritageLandingData(show, trial, allTrials);
  // INTENT: "See classes" must reach a PUBLIC surface. The registration wizard
  // (entryWizardUrl) is auth-gated, so a signed-out visitor would bounce to /sign-in.
  // The trial details page is public and lists the offered classes (UX-P2-04-EXP).
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  const theme = clubTheme(show?.accentColor, heritageColors.claret, heritageColors.paper);
  const themeVars = {
    '--hl-claret': theme.ink,
    '--hl-club': theme.fill,
    '--hl-on-club': theme.onFill,
    background: 'var(--hl-paper)',
    color: 'var(--hl-ink)',
  } as CSSProperties;

  // The strip offers Enter only once the hero's button has gone under it.
  const {
    targetRef: enterRef,
    barRef: stripRef,
    under: enterScrolledAway,
  } = useScrolledUnder<HTMLAnchorElement>(canEnterOnline);

  const hero = heroFacts(show, data, buildOfferedClasses(show));
  const hasVenueSection = Boolean(data.venueName || data.venueAddress);
  const navLinks = [
    { href: '#particulars', label: 'Particulars' },
    ...(data.judges.length > 0 ? [{ href: '#judges', label: 'Judges' }] : []),
    ...(classesHref ? [{ href: classesHref, label: 'Classes' }] : []),
    ...(hasVenueSection ? [{ href: '#day', label: 'The venue' }] : []),
  ];

  // INTENT: Heritage is a deliberately fixed-light public style. It keeps the
  // warm paper surface in dark app theme, while ink-band sections use separate
  // AA-safe dark-surface tokens guarded by heritagePaletteContrast tests.
  return (
    <div data-heritage className="min-h-screen" style={themeVars}>
      {/* React 19 native head tag hoisting — SEO + OG (§13.5) */}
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
        navRef={stripRef}
      />

      <main>
        <HeroBlock
          clubName={data.clubName}
          logoUrl={show?.logoUrl}
          showName={data.showName}
          showSubtitle={data.showSubtitle}
          trialStartDate={data.trialStartDate}
          trialEndDate={data.trialEndDate}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          classesHref={classesHref}
          entryWizardUrl={data.entryWizardUrl}
          canEnterOnline={canEnterOnline}
          enterRef={enterRef}
          premium={<PremiumDownloadSection show={show} />}
          {...hero}
          // The invitation names the town; the venue section below keeps the whole address.
          venue={formatVenueAddress([show?.city, show?.state]) || hero.venue}
        />

        {/* MYK9-3401: classes and judges sit right under the invitation, as numbered rows. */}
        <OfferedClassesSection
          show={show}
          className="hl-classes"
          title="Classes and judges"
          judgeByTrial={judgesByTrial(data.judges)}
        />

        <WelcomeSection welcomeText={data.welcomeText} trialChairName={data.trialChairName} />

        <JudgesSection judges={data.judges} />

        <ParticularsSection
          licenseLanguage={data.licenseLanguage}
          entryOpenDate={data.entryOpenDate}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          confirmationDate={data.confirmationDate}
          entryLimit={data.entryLimit}
          fees={data.fees}
          timezone={data.timezone}
        />
        <WithdrawalPolicySection showId={show?.id} className="mx-auto max-w-4xl px-6 py-10" />
        <RecordingFeeSection
          statement={data.recordingFee}
          className="mx-auto max-w-4xl px-6 py-10"
        />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="mx-auto max-w-4xl px-6 py-10"
        />
        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          journeySteps={data.journeySteps}
          timezone={data.timezone}
        />

        <PlanSection
          accommodations={data.accommodations}
          hospitalityNotes={data.hospitalityNotes}
        />

        <OnTheDaySection
          venueName={data.venueName}
          venueAddress={data.venueAddress}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
          hospitalityNotes={data.hospitalityNotes}
        />

        <OfficersSection
          officers={data.officers}
          secretaryName={data.secretaryName}
          secretaryEmail={data.secretaryEmail}
        />

        <FinalCtaBand canEnterOnline={canEnterOnline} entryClosed={entryClosed} />
      </main>

      <HeritageFooter
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        secretaryName={data.secretaryName}
        secretaryEmail={data.secretaryEmail}
      />

      {/* MYK9-633: last child, after the footer — the in-flow spacer this
          renders reserves space at the true end of the document instead of
          opening a gap mid-page (see StickyEntryCtaBar's own doc comment). */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        className="hl-on-ink"
        surface={{
          background: 'var(--hl-ink)',
          borderTop: '1px solid var(--hl-claret)',
          buttonBackground: 'var(--hl-paper)',
          buttonColor: 'var(--hl-ink)',
          fontFamily: "'EB Garamond', Georgia, serif",
          fontWeight: 600,
          fontSize: 17,
        }}
      />
    </div>
  );
}
