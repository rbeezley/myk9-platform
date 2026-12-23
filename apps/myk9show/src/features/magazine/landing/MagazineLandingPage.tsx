import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { useEffect, useMemo, type CSSProperties } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeSection } from '@/features/_shared/landing/RecordingFeeSection';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { useScrolledUnder } from '@/features/_shared/hooks/useScrolledUnder';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { DEFAULT_CLUB_COLOR, ensureMagazinePageFontsLoaded, PAPER } from './pageTheme';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { useMagazineLandingData } from './useMagazineLandingData';
import { StickyNav } from './sections/StickyNav';
import { CoverSpread } from './sections/CoverSpread';
import { WelcomeSection } from './sections/WelcomeSection';
import { JudgesSection } from './sections/JudgesSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { RosterSection } from './sections/RosterSection';
import { PlanSection } from './sections/PlanSection';
import { OnTheDaySection } from './sections/OnTheDaySection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalEditorialBand } from './sections/FinalEditorialBand';
import { MagazineFooter } from './sections/MagazineFooter';
import '../magazine.css';
import './coverPage.css';

interface MagazineLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

/**
 * Magazine-style public trial landing page. Mounts when
 * `getShowStyle(show) === 'magazine'`.
 *
 * The `data-magazine` root attribute scopes every `.mz-*` rule in
 * `magazine.css`, so adding this import to a non-Magazine surface is a
 * no-op visually.
 *
 * SEO/OG meta is rendered via React 19's native `<title>` / `<meta>` head
 * tag hoisting — matches the Heritage / Banner pattern.
 */
export function MagazineLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: MagazineLandingPageProps) {
  useEffect(() => {
    ensureMagazinePageFontsLoaded();
  }, []);

  const data = useMagazineLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  const editionLabel = useMemo(() => {
    const year = data.trialStartDate
      ? new Date(data.trialStartDate).getFullYear()
      : new Date().getFullYear();
    return `Edition · ${year}`;
  }, [data.trialStartDate]);

  const theme = clubTheme(show?.accentColor, DEFAULT_CLUB_COLOR, PAPER);
  const themeVars = {
    '--mz-club': theme.fill,
    '--mz-on-club': theme.onFill,
    '--mz-club-ink': theme.ink,
    background: 'var(--mz-paper)',
    color: 'var(--mz-ink)',
  } as CSSProperties;

  // The strip offers Enter only once the cover's button has gone under it.
  const {
    targetRef: enterRef,
    barRef: stripRef,
    under: enterScrolledAway,
  } = useScrolledUnder<HTMLAnchorElement>(canEnterOnline);

  const navLinks = [
    ...(classesHref ? [{ href: classesHref, label: 'Classes' }] : []),
    ...(data.judges.length > 0 ? [{ href: '#judges', label: 'Judges' }] : []),
    { href: '#particulars', label: 'Fees and limits' },
    ...(data.accommodations.length > 0 ? [{ href: '#plan', label: 'Where to stay' }] : []),
  ];

  return (
    <div data-magazine data-magazine-page className="min-h-screen" style={themeVars}>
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
      <meta name="twitter:card" content="summary_large_image" />
      {data.coverImageUrl && <meta property="og:image" content={data.coverImageUrl} />}

      <StickyNav
        links={navLinks}
        entryWizardUrl={data.entryWizardUrl}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
        showCta={enterScrolledAway}
        navRef={stripRef}
      />

      <CoverSpread
        show={show}
        clubName={data.clubName}
        showName={data.showName}
        licenseLanguage={data.licenseLanguage}
        trialStartDate={data.trialStartDate}
        trialEndDate={data.trialEndDate}
        trialsCount={data.trials.length}
        place={data.venueName ?? data.venueCity ?? data.venueAddress}
        coverImageUrl={data.coverImageUrl}
        coverCaption={data.coverCaption}
        fee={
          data.feeToday
            ? { amount: data.feeToday, unit: 'per dog, per class' }
            : data.fees[0]
              ? { amount: data.fees[0].amount, unit: data.fees[0].label }
              : null
        }
        entryCloseDate={data.entryCloseDate}
        entryWindow={data.entryWindow}
        entryLimit={data.entryLimit}
        timezone={data.timezone}
        entryWizardUrl={data.entryWizardUrl}
        classesHref={classesHref}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
        enterRef={enterRef}
      />

      <main>
        <WelcomeSection
          welcomeText={data.welcomeText}
          trialChairName={data.trialChairName}
          pullQuote={data.pullQuote}
          pullQuoteAttribution={data.pullQuoteAttribution}
        />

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
        <WithdrawalPolicySection
          showId={show?.id}
          className="mz-section mx-auto w-full max-w-[1280px] px-6 py-16 md:px-16 md:py-24"
        />
        <RecordingFeeSection
          statement={data.recordingFee}
          className="mz-section mx-auto w-full max-w-[1280px] px-6 py-16 md:px-16 md:py-24"
        />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="mz-section mx-auto w-full max-w-[1280px] px-6 py-16 md:px-16 md:py-24"
        />

        <RosterSection
          entryCount={data.entryCount}
          entryLimit={data.entryLimit}
          journeySteps={data.journeySteps}
          timezone={data.timezone}
          pastShow={data.rosterIsFinal}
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

        <div className="mz-classes">
          <OfferedClassesSection show={show} className="mz-section" />
        </div>

        <FinalEditorialBand
          classesHref={classesHref}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
      </main>

      <MagazineFooter
        clubName={data.clubName}
        memberClubLanguage={data.memberClubLanguage}
        secretaryName={data.secretaryName}
        secretaryEmail={data.secretaryEmail}
        editionLabel={editionLabel}
      />

      {/* MYK9-633: last child, after the footer — see StickyEntryCtaBar's
          doc comment for why placement matters. */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        label="Enter the trial"
        surface={{
          background: 'var(--mz-ink)',
          buttonBackground: 'var(--mz-paper)',
          buttonColor: 'var(--mz-ink)',
          fontFamily: 'var(--mz-display)',
          fontStyle: 'italic',
          fontWeight: 500,
          fontSize: 16,
        }}
      />
    </div>
  );
}
