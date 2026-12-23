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
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { useScrolledUnder } from '@/features/_shared/hooks/useScrolledUnder';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { ensureMonogramFontsLoaded } from '../fonts';
import { MONOGRAM_CLUB_COLOR, monogramColors } from '../tokens';
import { heroFacts } from './heroFacts';
import { useMonogramLandingData } from './useMonogramLandingData';
import { StickyNav } from './sections/StickyNav';
import { HeroBlock } from './sections/HeroBlock';
import { WelcomeSection } from './sections/WelcomeSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { JudgesSection } from './sections/JudgesSection';
import { RosterSection } from './sections/RosterSection';
import { PlanSection } from './sections/PlanSection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalCtaBand } from './sections/FinalCtaBand';
import { MonogramFooter } from './sections/MonogramFooter';
import '../monogram.css';
import '../monogram-classes.css';

interface MonogramLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Monogram-style public trial landing page. Renders when
 * `getShowStyle(show) === 'monogram'` (or `'banner'` until Banner ships its
 * own landing — Banner uses Monogram as the closest visual fallback).
 *
 * Props match HeritageLandingPage so the dispatch in ShowDetailsPage stays
 * a uniform 3-way branch.
 *
 * The `data-monogram` attribute scopes all `.mg-*` rules from monogram.css.
 */
export function MonogramLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: MonogramLandingPageProps) {
  useEffect(() => {
    ensureMonogramFontsLoaded();
  }, []);

  const data = useMonogramLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline =
    hasEntryClassInventory !== false && !entryCountdown.closed && !entryPendingReason;

  const theme = clubTheme(show?.accentColor, MONOGRAM_CLUB_COLOR, monogramColors.paper);
  const themeVars = {
    '--mg-club': theme.fill,
    '--mg-on-club': theme.onFill,
    '--mg-club-ink': theme.ink,
    background: 'var(--mg-paper, #f3eee4)',
    color: 'var(--mg-ink, #1c1815)',
  } as CSSProperties;

  // The strip offers Enter only once the hero's button has gone under it.
  const {
    targetRef: enterRef,
    barRef: stripRef,
    under: enterScrolledAway,
  } = useScrolledUnder<HTMLAnchorElement>(canEnterOnline);

  const hero = heroFacts(show, data, buildOfferedClasses(show));
  const navLinks = [
    { href: '#particulars', label: 'Particulars' },
    ...(data.judges.length > 0 ? [{ href: '#judges', label: 'Judges' }] : []),
    ...(classesHref ? [{ href: classesHref, label: 'Classes' }] : []),
    ...(data.accommodations.length > 0 || data.hospitalityNotes
      ? [{ href: '#plan', label: 'The venue' }]
      : []),
  ];

  return (
    <div data-monogram className="min-h-screen" style={themeVars}>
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
        clubName={data.clubName}
        monogramLetters={data.monogramLetters}
        logoUrl={show?.logoUrl}
        links={navLinks}
        entryWizardUrl={data.entryWizardUrl}
        canEnterOnline={canEnterOnline}
        entryClosed={entryCountdown.closed}
        showCta={enterScrolledAway}
        navRef={stripRef}
      />

      <main>
        <HeroBlock
          monogramLetters={data.monogramLetters}
          logoUrl={show?.logoUrl}
          showName={data.showName}
          showSubtitle={data.showSubtitle}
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
          entryWizardUrl={data.entryWizardUrl}
          canEnterOnline={canEnterOnline}
          enterRef={enterRef}
          premium={<PremiumDownloadSection show={show} />}
          {...hero}
        />

        {/* MYK9-3400: classes and judges sit right under the hero, as numbered rows. */}
        <OfferedClassesSection
          show={show}
          className="mg-section mg-classes"
          title="Classes and judges"
          judgeByTrial={
            new Map(data.trials.flatMap(t => (t.judgeName ? [[t.id, t.judgeName] as const] : [])))
          }
        />

        <WelcomeSection
          welcomeText={data.welcomeText}
          trialChairName={data.trialChairName}
          monogramLetters={data.monogramLetters}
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
        />
        <WithdrawalPolicySection showId={show?.id} className="mg-section" />
        <RecordingFeeSection statement={data.recordingFee} className="mg-section" />
        <ScoutingStatementSection statement={data.scoutingStatement} className="mg-section" />
        <JudgesSection judges={data.judges} trialsCount={data.trials.length} />

        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          pastShow={data.rosterIsFinal}
        />

        <PlanSection
          accommodations={data.accommodations}
          hospitalityNotes={data.hospitalityNotes}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
        />

        <OfficersSection
          officers={data.officers}
          secretaryName={data.secretaryName}
          secretaryEmail={data.secretaryEmail}
        />
      </main>

      <MonogramFooter
        monogramLetters={data.monogramLetters}
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        licenseLanguage={data.licenseLanguage}
        venueAddress={data.venueAddress}
        logoUrl={show?.logoUrl}
      />

      {/* Rendered AFTER the footer, not inside <main> above (round-3 review,
          MYK9-565): FinalCtaBand's in-flow spacer reserves its fixed bar's
          height by sitting right before it in document order. Placed mid-page
          (its old position, next to the CTA it repeats) that spacer opened a
          blank gap THERE while the footer — now the true last element — was
          still left uncovered under the bar. As the last child here, the
          spacer instead reserves space at the actual end of the document. */}
      <FinalCtaBand
        entryWizardUrl={data.entryWizardUrl}
        entryCloseDate={data.entryCloseDate}
        entryWindow={data.entryWindow}
        timezone={data.timezone}
        canEnterOnline={canEnterOnline}
      />
    </div>
  );
}
