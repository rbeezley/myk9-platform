import type { ReactNode, Ref } from 'react';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { buildDateBlock } from '@/features/_shared/landing/dateBlock';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import { MonogramGoldRule } from '../../components/MonogramGoldRule';
import { formatDateInTimezone } from '../utils/dateFormat';

export interface MonogramHeroFee {
  amount: string;
  /** The day-of price, when it differs. */
  dayOf?: string | null;
}

interface HeroBlockProps {
  monogramLetters: string;
  /** With a club logo the drawn initials are left out, watermark included. */
  logoUrl?: string | null | undefined;
  showName: string;
  showSubtitle: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  entryLimit: number | null;
  fee?: MonogramHeroFee | null | undefined;
  venueName: string | null;
  venueCity: string | null;
  /** Full address, shown when no structured venue name or city is set. */
  venueAddress?: string | null;
  /** "Tulsa, Oklahoma": set large, with the venue name or street under it. */
  town?: string | null | undefined;
  street?: string | null | undefined;
  /** Empty when the show holds no address: no Directions link is offered then. */
  mapsTarget?: string | undefined;
  /** e.g. "Container, Interior" and "Novice to Master". */
  elementsLabel?: string | undefined;
  levelsLabel?: string | undefined;
  timezone: string;
  classesHref: string | null;
  entryWizardUrl: string;
  canEnterOnline?: boolean;
  enterRef?: Ref<HTMLAnchorElement> | undefined;
  /** The published premium's download link. */
  premium?: ReactNode;
}

/** The Monogram hero (MYK9-3400): title, dates, four facts and the entry actions. */
export function HeroBlock({
  monogramLetters,
  logoUrl,
  showName,
  showSubtitle,
  trialStartDate,
  trialEndDate,
  entryCloseDate,
  entryWindow,
  entryLimit,
  fee,
  venueName,
  venueCity,
  venueAddress = null,
  town,
  street,
  mapsTarget,
  elementsLabel,
  levelsLabel,
  timezone,
  classesHref,
  entryWizardUrl,
  canEnterOnline = true,
  enterRef,
  premium,
}: HeroBlockProps) {
  const pending = usePendingEntryCopy();
  const enterLabel = useEntryCtaLabel('Enter this show');
  const openStatus = useOpenStatusLabel('Entries are open');
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const entryClosed = countdown.closed;
  const canShowEntryCta = canEnterOnline && !entryClosed;
  const date = buildDateBlock(trialStartDate, trialEndDate);
  const dates =
    date &&
    (date.cross
      ? `${date.top} to ${date.middle}, ${date.bottom}`
      : `${date.top} ${date.middle}, ${date.bottom}`);
  // A passed or cancelled close never reads as still pending (MYK9-3349).
  const closeDay =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.monthDayLong.split(' at ')[0] ??
        formatDateInTimezone(entryCloseDate, timezone, 'monthDay'))
      : null;
  const closeValue =
    closeDay ??
    (pending.kind === 'cancelled' ? pending.nav : entryClosed ? 'Closed' : TO_BE_ANNOUNCED_LABEL);
  const venueLabel = [venueName, venueCity].filter(Boolean).join(' · ') || venueAddress || null;
  const venueValue = town || venueLabel;
  const venueDetail = town ? [venueName, street].filter(Boolean) : [];

  return (
    <header className="mg-hero">
      {!logoUrl && (
        <div className="mg-hero__monogram" aria-hidden>
          {monogramLetters.slice(0, 2)}
        </div>
      )}
      <div className="mg-hero__inner">
        {showSubtitle && <p className="mg-hero__kicker">{showSubtitle}</p>}
        <FittedText
          className="mg-hero__title"
          text={showName || 'Untitled Trial'}
          max={60}
          phoneMax={30}
          maxHeight={140}
        />
        {dates && <p className="mg-hero__dates">{dates}</p>}
        <MonogramGoldRule />

        <dl className="mg-hero__meta" style={{ marginTop: 18 }}>
          {fee && (
            <div className="mg-hero__meta-cell">
              <dt>Entry fee</dt>
              <dd className="mg-hero__value">{fee.amount}</dd>
              <dd>per dog, per class{fee.dayOf ? ` · ${fee.dayOf} day of` : ''}</dd>
            </div>
          )}
          <div className="mg-hero__meta-cell">
            <dt>{countdown.closeAhead ? 'Entries close' : 'Entries'}</dt>
            <dd className="mg-hero__value">{closeValue}</dd>
            {closeDay && entryWindow?.close && <dd>{entryWindow.close.clockWithZone}</dd>}
          </div>
          <div className="mg-hero__meta-cell">
            <dt>Entry limit</dt>
            <dd className="mg-hero__value">{formatEntryLimit(entryLimit)}</dd>
          </div>
          <div className="mg-hero__meta-cell">
            <dt>Venue</dt>
            <dd className="mg-hero__value">{venueValue || TO_BE_ANNOUNCED_LABEL}</dd>
            {venueDetail.map(line => (
              <dd key={line}>{line}</dd>
            ))}
            {mapsTarget && (
              <dd>
                <a
                  href={buildVenueMapsUrls(mapsTarget).directionsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Directions
                </a>
              </dd>
            )}
          </div>
        </dl>

        {!canShowEntryCta && (
          <p className="mg-hero__notice">
            {entryClosed ? (
              <LateEntryContact lead="Entries are closed for this show. " />
            ) : (
              pending.sentence
            )}
          </p>
        )}

        <div className="mg-hero__actions">
          {canShowEntryCta && (
            <a ref={enterRef} className="mg-hero__enter" href={entryWizardUrl}>
              {enterLabel}
            </a>
          )}
          <SeeClassesLink
            href={classesHref}
            label="See classes"
            className="mg-hero__see"
            style={{ fontSize: 19, minHeight: 52, opacity: 1, textDecoration: 'none' }}
          />
        </div>

        {elementsLabel && (
          <p className="mg-hero__offered">
            <strong>{elementsLabel}</strong>
            {levelsLabel && ` · ${levelsLabel}`}
          </p>
        )}
        <div className="mg-hero__links">
          {canShowEntryCta && <p>{openStatus}</p>}
          {premium}
        </div>
      </div>
    </header>
  );
}
