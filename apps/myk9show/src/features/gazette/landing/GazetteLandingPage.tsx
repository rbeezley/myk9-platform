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
import { heroFacts, judgesByTrial } from '@/features/_shared/landing/heroFacts';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { useScrolledUnder } from '@/features/_shared/hooks/useScrolledUnder';
import { formatVenueAddress } from '@/utils/venueMaps';
import { deriveRegistryId, getRegistrySportName, getTrialRegistry } from '@/features/registries';
import { gazetteColors } from '../tokens';
import { gazetteLead } from '../lead';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { ensureGazetteFontsLoaded } from '../fonts';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { useGazetteLandingData } from './useGazetteLandingData';
import { StickyNav } from './sections/StickyNav';
import { HeroBlock } from './sections/HeroBlock';
import { WelcomeSection } from './sections/WelcomeSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { JudgesSection } from './sections/JudgesSection';
import { RosterSection } from './sections/RosterSection';
import { ClassifiedsSection } from './sections/ClassifiedsSection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalCtaSection } from './sections/FinalCtaSection';
import { GazetteFooter } from './sections/GazetteFooter';
import '../gazetteFront.css';
import '../gazette.css';

interface GazetteLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Gazette-style public show landing page. ShowDetailsPage dispatches it through
 * the styled landing registry when `getShowStyle(show) === 'gazette'`.
 *
 * `data-gazette` on the root element scopes all .gz-* CSS rules (gazette.css).
 * Reduced-motion handling lives inside individual sections via the shared
 * Heritage hook.
 */
export function GazetteLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: GazetteLandingPageProps) {
  useEffect(() => {
    ensureGazetteFontsLoaded();
  }, []);

  const data = useGazetteLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  const theme = clubTheme(show?.accentColor, gazetteColors.ink, gazetteColors.paper);
  const accent = clubTheme(show?.accentColor, gazetteColors.brown, gazetteColors.paper);
  const themeVars = {
    '--gz-brown': accent.ink,
    '--gz-club': theme.fill,
    '--gz-on-club': theme.onFill,
  } as CSSProperties;

  // The strip offers Enter only once the front page's button has gone under it.
  const {
    targetRef: enterRef,
    barRef: stripRef,
    under: enterScrolledAway,
  } = useScrolledUnder<HTMLAnchorElement>(canEnterOnline);

  const hero = heroFacts(show, data, buildOfferedClasses(show));
  const registryId = deriveRegistryId(getTrialRegistry(trial).id);
  const sport = `${registryId} ${getRegistrySportName(registryId)}`;
  const lead = gazetteLead({
    trialCount: allTrials.length,
    sport,
    city: show?.city,
    startDate: data.trialStartDate,
    endDate: data.trialEndDate,
    elements: hero.elementsLabel ? hero.elementsLabel.split(', ') : [],
    levelSpan: hero.levelsLabel,
  });

  const navLinks = [
    { href: '#particulars', label: 'Particulars' },
    ...(data.judges.length > 0 ? [{ href: '#judges', label: 'Judges' }] : []),
    ...(classesHref ? [{ href: classesHref, label: 'Classes' }] : []),
  ];

  return (
    <div data-gazette className="min-h-screen" style={themeVars}>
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
          place={formatVenueAddress([show?.city, show?.state]) || hero.venue}
          sport={sport}
          lead={lead}
          trialStartDate={data.trialStartDate}
          trialEndDate={data.trialEndDate}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          fee={hero.fee}
          timezone={data.timezone}
          classesHref={classesHref}
          entryWizardUrl={data.entryWizardUrl}
          canEnterOnline={canEnterOnline}
          enterRef={enterRef}
          premium={<PremiumDownloadSection show={show} />}
        />

        {/* MYK9-3402: trials and judges sit right under the front page, as numbered rows. */}
        <OfferedClassesSection
          show={show}
          className="gz-classes"
          title="Trials and judges"
          judgeByTrial={judgesByTrial(data.judges)}
        />

        <WelcomeSection
          welcomeText={data.welcomeText}
          trialChairName={data.trialChairName}
          trialChairTitle={data.trialChairTitle}
        />

        <ParticularsSection
          licenseLanguage={data.licenseLanguage}
          entryOpenDate={data.entryOpenDate}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          confirmationDate={data.confirmationDate}
          entryLimit={data.entryLimit}
          venueAddress={data.venueAddress}
          fees={data.fees}
          timezone={data.timezone}
        />
        <WithdrawalPolicySection
          showId={show?.id}
          className="mx-auto max-w-[1100px] border-b px-6 py-12 md:px-12 md:py-14"
        />
        <RecordingFeeSection
          statement={data.recordingFee}
          className="mx-auto max-w-[1100px] border-b px-6 py-12 md:px-12 md:py-14"
        />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="mx-auto max-w-[1100px] border-b px-6 py-12 md:px-12 md:py-14"
        />
        <JudgesSection judges={data.judges} />

        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          journeySteps={data.journeySteps}
          timezone={data.timezone}
          pastShow={data.rosterIsFinal}
        />

        <ClassifiedsSection
          accommodations={data.accommodations}
          hospitalityNotes={data.hospitalityNotes}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
        />

        <OfficersSection officers={data.officers} secretaryName={data.secretaryName} />

        <FinalCtaSection
          classesHref={classesHref}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
      </main>

      <GazetteFooter
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        secretaryName={data.secretaryName}
        secretaryEmail={data.secretaryEmail}
        secretaryPhone={data.secretaryPhone}
      />

      {/* MYK9-633: last child, after the footer — see StickyEntryCtaBar's
          doc comment for why placement matters. */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        label="Enter This Show"
        surface={{
          background: 'var(--gz-deep)',
          borderTop: '1px solid var(--gz-paper)',
          buttonBackground: 'var(--gz-paper)',
          buttonColor: 'var(--gz-ink)',
          fontFamily: "'Playfair Display', Georgia, serif",
          fontWeight: 700,
          letterSpacing: '0.04em',
          textTransform: 'uppercase',
        }}
      />
    </div>
  );
}
