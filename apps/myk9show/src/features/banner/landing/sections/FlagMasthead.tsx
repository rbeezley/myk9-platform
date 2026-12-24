import type { ReactNode, Ref } from 'react';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
  useShowWaitlist,
} from '@/features/_shared/landing/showWaitlistContext';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { formatShowDate } from '@/features/_shared/landing/calendarDate';
import type { HeroFee } from '@/features/_shared/landing/heroFacts';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { BannerFlagBar } from '../../components/BannerFlagBar';
import { formatDateInTimezone, formatDateRange } from '../utils/dateFormat';
import type { BannerBrandColors } from '../../hooks/useBannerBrandColor';

interface FlagMastheadProps {
  brandColors: BannerBrandColors;
  logoUrl?: string | null | undefined;
  showName: string;
  showSubtitle: string;
  clubName: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  fee?: HeroFee | null | undefined;
  /** "Tulsa, OK" or the typed address's first line. */
  venue?: string | null | undefined;
  /** The lines under the town: venue name and street. */
  venueDetail?: string[] | undefined;
  /** e.g. "Container, Interior" and "Novice to Master". */
  elementsLabel?: string | undefined;
  levelsLabel?: string | undefined;
  timezone: string;
  classesHref: string | null;
  entryWizardUrl?: string;
  canEnterOnline?: boolean;
  enterRef?: Ref<HTMLAnchorElement> | undefined;
  /** The published premium's download link. */
  premium?: ReactNode;
}

/** "Friday and Saturday, 2027"; a longer run reads "Friday to Sunday, 2027". */
function weekdays(start: string, end: string | null, timezone: string): string {
  const day = (iso: string) => formatShowDate(iso, timezone, { weekday: 'long' });
  const year = formatShowDate(start, timezone, { year: 'numeric' });
  const first = day(start);
  const last = end ? day(end) : first;
  const nights = end ? (Date.parse(end) - Date.parse(start)) / 86_400_000 : 0;
  const days = nights < 1 ? first : `${first} ${nights < 2 ? 'and' : 'to'} ${last}`;
  return [days, year].filter(Boolean).join(', ');
}

/**
 * The masthead: a full-bleed band in the club's color holding the club's name and logo, whether
 * entries are open, the show's name, its facts, and the two actions (MYK9-3403).
 */
export function FlagMasthead({
  brandColors,
  logoUrl,
  showName,
  showSubtitle,
  clubName,
  trialStartDate,
  trialEndDate,
  entryCloseDate,
  entryWindow,
  fee,
  venue,
  venueDetail = [],
  elementsLabel,
  levelsLabel,
  timezone,
  classesHref,
  entryWizardUrl = '',
  canEnterOnline = true,
  enterRef,
  premium,
}: FlagMastheadProps) {
  const pending = usePendingEntryCopy();
  const enterLabel = useEntryCtaLabel('Enter This Show');
  const openStatus = useOpenStatusLabel('Entries are open');
  // The waitlist can close before entries do, so a full show states no countdown.
  const waitlisted = useShowWaitlist();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const canShowEntryCta = canEnterOnline && !countdown.closed;

  const dates = formatDateRange(trialStartDate, trialEndDate, timezone);
  // A passed or cancelled close never reads as still pending (MYK9-3349).
  const closeDay =
    entryCloseDate && countdown.closeAhead
      ? formatDateInTimezone(entryCloseDate, timezone, 'monthDay')
      : null;
  const closeDetail = closeDay
    ? [
        formatShowDate(entryCloseDate!, timezone, { year: 'numeric' }),
        entryWindow?.close?.clockWithZone,
      ]
        .filter(Boolean)
        .join(', ')
    : '';
  const per = fee?.classesDiffer ? 'some classes differ' : 'per dog, per class';
  const daysLeft = countdown.hasTarget
    ? countdown.days > 0
      ? `closes in ${countdown.days} ${countdown.days === 1 ? 'day' : 'days'}`
      : 'closes in less than a day'
    : null;
  const offered = [elementsLabel, levelsLabel].filter(Boolean).join(' · ');

  return (
    <BannerFlagBar variant="masthead" color={brandColors.flag} textColor={brandColors.textOnFlag}>
      <p className="bn-mast__club">
        <ClubEmblem logoUrl={logoUrl} clubName={clubName} className="bn-mast__emblem" />
        <span>{clubName}</span>
      </p>

      <div className="bn-mast__status">
        {canShowEntryCta ? (
          <>
            <span className="bn-status-dot" aria-hidden />
            <span>{[openStatus, waitlisted ? null : daysLeft].filter(Boolean).join(' · ')}</span>
          </>
        ) : countdown.closed ? (
          <LateEntryContact lead="Entries are closed for this show. " />
        ) : (
          <span>{pending.sentence}</span>
        )}
      </div>

      <FittedText
        className="bn-mast__title"
        text={showName || 'Untitled Trial'}
        max={80}
        phoneMax={42}
        maxHeight={240}
      />
      {showSubtitle && <p className="bn-mast__subtitle">{showSubtitle}</p>}
      {offered && <p className="bn-mast__offered">{offered}</p>}

      <dl className="bn-mast__facts">
        {dates && trialStartDate && (
          <div className="bn-mast__fact">
            <dt>Dates</dt>
            <dd>
              <strong>{dates}</strong>
              {weekdays(trialStartDate, trialEndDate, timezone)}
            </dd>
          </div>
        )}
        {fee && (
          <div className="bn-mast__fact">
            <dt>Entry fee</dt>
            <dd>
              <strong>{fee.amount}</strong>
              {per}
              {fee.dayOf && <span className="bn-mast__wide"> · {fee.dayOf} day of</span>}
            </dd>
          </div>
        )}
        {closeDay && (
          <div className="bn-mast__fact">
            <dt>Entries close</dt>
            <dd>
              <strong>{closeDay}</strong>
              {closeDetail}
            </dd>
          </div>
        )}
        {fee?.dayOf && (
          <div className="bn-mast__fact bn-mast__narrow">
            <dt>Day of the trial</dt>
            <dd>
              <strong>{fee.dayOf}</strong>
              per dog, per class
            </dd>
          </div>
        )}
        {venue && (
          <div className="bn-mast__fact bn-mast__fact--venue">
            <dt>Venue</dt>
            <dd>
              <strong>{venue}</strong>
              {venueDetail.join(', ')}
            </dd>
          </div>
        )}
      </dl>

      <div className="bn-mast__actions">
        {canShowEntryCta && (
          <a
            ref={enterRef}
            className="bn-mast__enter"
            href={entryWizardUrl}
            style={{
              background: brandColors.textOnFlag,
              // White on a flag-colored label uses the text-safe flag (MYK9-765).
              color: brandColors.textOnFlag === '#ffffff' ? brandColors.flagText : '#ffffff',
            }}
          >
            {enterLabel}
          </a>
        )}
        <SeeClassesLink
          href={classesHref}
          label="See Classes"
          className="bn-mast__see"
          style={{ minHeight: 56, opacity: 1, textDecoration: 'none', fontSize: 18 }}
        />
      </div>
      {premium && <div className="bn-mast__premium">{premium}</div>}
    </BannerFlagBar>
  );
}
