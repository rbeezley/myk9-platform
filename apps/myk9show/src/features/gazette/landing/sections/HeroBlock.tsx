import type { ReactNode, Ref } from 'react';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import type { HeroFee } from '@/features/_shared/landing/heroFacts';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { GazetteDoubleRule } from '../../components/GazetteDoubleRule';
import { gazetteDateRange } from '../../lead';
import { formatDateInTimezone } from '../utils/dateFormat';

interface HeroBlockProps {
  clubName: string;
  logoUrl?: string | null | undefined;
  showName: string;
  /** "Tulsa, OK". */
  place?: string | null | undefined;
  /** "AKC Scent Work". */
  sport: string;
  lead: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  fee?: HeroFee | null | undefined;
  timezone: string;
  classesHref: string | null;
  entryWizardUrl?: string;
  canEnterOnline?: boolean;
  enterRef?: Ref<HTMLAnchorElement> | undefined;
  /** The published premium's download link. */
  premium?: ReactNode;
}

/** "January 29, 2027" sets as "Jan 29", so it stays on one line in a phone's third. */
const shortMonth = (day: string) =>
  day.replace(/, \d{4}$/, '').replace(/^([A-Z][a-z]{2})[a-z]+/, '$1');

/** The front page: club masthead, the event as the headline, the facts, then the two actions. */
export function HeroBlock({
  clubName,
  logoUrl,
  showName,
  place,
  sport,
  lead,
  trialStartDate,
  trialEndDate,
  entryCloseDate,
  entryWindow,
  fee,
  timezone,
  classesHref,
  entryWizardUrl = '',
  canEnterOnline = true,
  enterRef,
  premium,
}: HeroBlockProps) {
  const pending = usePendingEntryCopy();
  const enterLabel = useEntryCtaLabel('Enter This Show');
  const openStatus = useOpenStatusLabel('Entries are open');
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const canShowEntryCta = canEnterOnline && !countdown.closed;
  const dates = gazetteDateRange(trialStartDate, trialEndDate);
  // A passed or cancelled close never reads as still pending (MYK9-3349).
  const closeDay =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.monthDayLong.split(' at ')[0] ??
        formatDateInTimezone(entryCloseDate, timezone, 'long'))
      : null;
  const per = fee?.classesDiffer ? 'some classes differ' : 'per dog, per class';
  const lede = Array.from(lead);

  return (
    <header id="overview" className="gz-hero">
      <p className="gz-hero__masthead">
        <ClubEmblem logoUrl={logoUrl} clubName={clubName} className="gz-hero__emblem" />
        <span>{clubName}</span>
      </p>
      <GazetteDoubleRule />
      <p className="gz-hero__line">
        <span>{place}</span>
        <span>{sport}</span>
      </p>
      <FittedText
        className="gz-hero__title"
        text={showName || 'Untitled Trial'}
        max={68}
        phoneMax={38}
        maxHeight={160}
      />
      {dates && <p className="gz-hero__dates">{dates}</p>}
      {lede.length > 0 && (
        <p className="gz-hero__lead">
          <span className="gz-dropcap">{lede[0]}</span>
          {lede.slice(1).join('')}
        </p>
      )}

      {(fee || closeDay) && (
        <dl className="gz-hero__facts">
          {fee && (
            <div>
              <dt>Entry fee</dt>
              <dd>
                <strong>{fee.amount}</strong>
                {per}
              </dd>
            </div>
          )}
          {fee?.dayOf && (
            <div>
              <dt>Day of trial</dt>
              <dd>
                <strong>{fee.dayOf}</strong>
                per dog, per class
              </dd>
            </div>
          )}
          {closeDay && (
            <div>
              <dt>Entries close</dt>
              <dd>
                <strong>{shortMonth(closeDay)}</strong>
                {entryWindow?.close?.clockWithZone}
              </dd>
            </div>
          )}
        </dl>
      )}

      <div className="gz-hero__actions">
        {canShowEntryCta && (
          <a ref={enterRef} className="gz-hero__enter" href={entryWizardUrl}>
            {enterLabel}
          </a>
        )}
        <SeeClassesLink
          href={classesHref}
          label="See Classes"
          className="gz-hero__see"
          style={{ minHeight: 52, opacity: 1, textDecoration: 'none' }}
        />
      </div>
      <div className="gz-hero__status">
        {canShowEntryCta ? (
          <strong>{openStatus}</strong>
        ) : countdown.closed ? (
          <LateEntryContact lead="Entries are closed for this show. " />
        ) : (
          <span>{pending.sentence}</span>
        )}
        {premium}
      </div>
    </header>
  );
}
