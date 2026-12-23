import { useEffect, type CSSProperties } from 'react';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { buildOfferedClasses } from '@/features/_shared/landing/offeredClasses';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeSection } from '@/features/_shared/landing/RecordingFeeSection';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { useLandingShowData } from '@/features/_shared/landing/useLandingShowData';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { formatVenueAddress } from '@/utils/venueMaps';
import { publicVenueLines } from '../../../../../../supabase/functions/_shared/showPublicFacts.ts';
import { ensureFieldGuideParkFontsLoaded } from '../fonts';
import { Hero } from './sections/Hero';
import { SectionNav, type SectionLink } from './sections/SectionNav';
import { WelcomeSection } from './sections/WelcomeSection';
import { ParticularsSection } from './sections/ParticularsSection';
import { JudgesSection } from './sections/JudgesSection';
import { RosterSection } from './sections/RosterSection';
import { ScheduleSection } from './sections/ScheduleSection';
import { VenueSection } from './sections/VenueSection';
import { OfficersSection } from './sections/OfficersSection';
import { FinalCtaSection } from './sections/FinalCtaSection';
import { FieldGuideFooter } from './sections/FieldGuideFooter';
import { Landscape } from './sections/Landscape';
import fern from './art/fern.webp';
import watsonia from './art/watsonia.webp';
import pomegranate from './art/pomegranate.webp';
import './fieldGuideLanding.css';

const DEFAULT_CLUB_COLOR = '#23523a';
/** Matches --fgl-paper in fieldGuideLanding.css. */
const PAPER = '#fbf5e6';

interface FieldGuideLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

function Fern() {
  return (
    <div className="fgl-fern" aria-hidden="true">
      <img src={fern} alt="" />
      <img src={fern} alt="" />
    </div>
  );
}

/**
 * Field Guide public show page, renders when `getShowStyle(show) === 'fieldGuide'`.
 *
 * INTENT: an outdoor park guide an exhibitor can read standing outside with a leash in one
 * hand: what, when, where, cost, open or closed, and how to enter on the first screen.
 */
export function FieldGuideLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: FieldGuideLandingPageProps) {
  useEffect(() => {
    ensureFieldGuideParkFontsLoaded();
  }, []);

  const data = useLandingShowData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const countdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = countdown.closed;
  // A show whose entries open months from now must not advertise an Enter that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;
  const classElements = [
    ...new Set(
      buildOfferedClasses(show).flatMap(offered => offered.elements.map(item => item.element))
    ),
  ];
  const officers = data.clubOfficers ?? [];
  const town = formatVenueAddress([show?.city, show?.state]) || null;
  // The address the page prints: a typed one wins over the town columns (MYK9-3419).
  const mapsTarget = publicVenueLines(
    show
      ? {
          location: show.location,
          venue_name: show.venueName,
          address: show.address,
          city: show.city,
          state: show.state,
          zip_code: show.zipCode,
        }
      : null
  ).join(', ');
  // The club's one accent color, made readable (MYK9-3366's shared rule).
  const theme = clubTheme(show?.accentColor, DEFAULT_CLUB_COLOR, PAPER);
  const themeVars = {
    '--fgl-club': theme.fill,
    '--fgl-on-club': theme.onFill,
    '--fgl-club-ink': theme.ink,
  } as CSSProperties;
  const description = `${data.showName}: ${data.showSubtitle}`;

  const links: SectionLink[] = [
    ...(classesHref ? [{ id: classesHref.slice(1), label: 'Classes' }] : []),
    ...(data.judges.length ? [{ id: 'judges', label: 'Judges' }] : []),
    ...(data.trials.some(item => item.date) ||
    data.hospitalityNotes ||
    data.awardsDescription ||
    data.houseRulesNotes
      ? [{ id: 'schedule', label: 'Schedule' }]
      : []),
    { id: 'venue', label: 'Venue' },
    { id: 'entry-info', label: 'Entry info' },
  ];

  return (
    <div data-field-guide-page className="fgl" style={themeVars}>
      <title>
        {data.showName} · {data.clubName}
      </title>
      <meta name="description" content={data.welcomeText ?? description} />
      <meta property="og:title" content={`${data.showName} · ${data.clubName}`} />
      <meta property="og:description" content={data.showSubtitle} />
      <meta property="og:type" content="event" />
      <meta property="og:url" content={typeof window !== 'undefined' ? window.location.href : ''} />
      {data.coverImageUrl && <meta property="og:image" content={data.coverImageUrl} />}
      <meta name="twitter:card" content="summary" />

      <Hero
        show={show}
        data={data}
        town={town}
        mapsTarget={mapsTarget}
        classElements={classElements}
        classesHref={classesHref}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
      />
      <SectionNav links={links} />

      <main>
        {/* Botanical plates in the margins, only where the screen has margin to spare. */}
        <img className="fgl-plate fgl-plate-left" src={watsonia} alt="" loading="lazy" />
        <img className="fgl-plate fgl-plate-right" src={pomegranate} alt="" loading="lazy" />
        <WelcomeSection welcomeText={data.welcomeText} trialChairName={data.trialChairName} />
        <OfferedClassesSection show={show} className="fgl-section fgl-column" />
        <Fern />
        <JudgesSection judges={data.judges} />
        <ScheduleSection
          trials={data.trials}
          timezone={data.timezone}
          hospitalityNotes={data.hospitalityNotes}
          awardsDescription={data.awardsDescription}
          houseRulesNotes={data.houseRulesNotes}
        />
        <VenueSection
          venueLine={data.venueAddress}
          mapsTarget={mapsTarget}
          accommodations={data.accommodations}
          vetClinic={data.vetClinic}
        />
        <Fern />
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
        <WithdrawalPolicySection showId={show?.id} className="fgl-section fgl-column" />
        <RecordingFeeSection statement={data.recordingFee} className="fgl-section fgl-column" />
        <ScoutingStatementSection
          statement={data.scoutingStatement}
          className="fgl-section fgl-column"
        />
        <RosterSection entryCount={data.entryCount} entryLimit={data.entryLimit} />
        <OfficersSection
          officers={officers}
          secretaryName={data.secretaryName}
          secretaryEmail={data.secretaryEmail}
        />
        <FinalCtaSection
          classesHref={classesHref}
          entryCloseDate={data.entryCloseDate}
          entryWindow={data.entryWindow}
          timezone={data.timezone}
          entryLimit={data.entryLimit}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
      </main>

      {data.coverImageUrl && (
        <div className="fgl-band">
          <Landscape seed={data.clubName} />
        </div>
      )}
      <FieldGuideFooter
        logoUrl={show?.logoUrl}
        clubName={data.clubName}
        clubKnown={data.clubKnown !== false}
        town={town}
        memberClubLanguage={data.memberClubLanguage}
        venueAddress={data.venueAddress}
      />

      {/* MYK9-633: last child, after the footer — see StickyEntryCtaBar's doc comment. */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        label="Enter this show"
        surface={{
          background: '#fffdf7',
          borderTop: '1px solid #b9ad92',
          buttonBackground: '#ad4413',
          buttonColor: '#ffffff',
          fontFamily: "'Public Sans', system-ui, sans-serif",
          fontWeight: 700,
          fontSize: 18,
        }}
      />
    </div>
  );
}
