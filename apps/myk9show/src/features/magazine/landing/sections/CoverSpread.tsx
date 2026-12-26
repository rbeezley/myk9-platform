import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import type { Ref } from 'react';
import type { Show } from '@/types/show-types';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { buildDateBlock, type DateBlock } from '@/features/_shared/landing/dateBlock';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { formatDateInTimezone } from '../utils/dateFormat';

interface CoverSpreadProps {
  show: Show | null | undefined;
  clubName: string;
  showName: string;
  licenseLanguage: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  trialsCount: number;
  place: string | null;
  coverImageUrl: string | null;
  coverCaption: string | null;
  fee: { amount: string; unit: string } | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  entryLimit: number | null;
  timezone: string;
  entryWizardUrl: string;
  classesHref: string | null;
  canEnterOnline: boolean;
  entryClosed: boolean;
  enterRef: Ref<HTMLAnchorElement>;
}

/** "February 5 & 6, 2027", or "Jan 31 to Feb 1, 2027" across months. */
function datesLine(date: DateBlock): string {
  return date.cross
    ? `${date.top} to ${date.middle}, ${date.bottom}`
    : `${date.top} ${date.middle}, ${date.bottom}`;
}

/**
 * MYK9-3366 Magazine D: the club's masthead, the cover (photograph, or a set piece of the dates
 * beside the drawing), the story column and the cover lines.
 */
export function CoverSpread({
  show,
  clubName,
  showName,
  licenseLanguage,
  trialStartDate,
  trialEndDate,
  trialsCount,
  place,
  coverImageUrl,
  coverCaption,
  fee,
  entryCloseDate,
  entryWindow,
  entryLimit,
  timezone,
  entryWizardUrl,
  classesHref,
  canEnterOnline,
  entryClosed,
  enterRef,
}: CoverSpreadProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const date = buildDateBlock(trialStartDate, trialEndDate);
  const enterLabel = useEntryCtaLabel('Enter the trial');
  const openStatus = useOpenStatusLabel('Entries open');
  const status = canEnterOnline ? openStatus : entryClosed ? 'Entries closed' : pending.nav;
  // Neither ahead nor passed means a cancelled show, which has no close to speak of (MYK9-3349).
  const closeDay =
    entryCloseDate && (countdown.closeAhead || countdown.closed)
      ? (entryWindow?.close?.day ?? formatDateInTimezone(entryCloseDate, timezone, 'short'))
      : null;
  const closeTime = entryCloseDate
    ? (entryWindow?.close?.clockWithZone ?? formatDateInTimezone(entryCloseDate, timezone, 'time'))
    : null;
  const edition = [date && (date.cross ? date.bottom : `${date.top} ${date.bottom}`), place]
    .filter(Boolean)
    .join(' \u00b7 ');

  return (
    <header className="mz-cover-spread">
      <div className="mz-mast">
        <ClubEmblem className="mz-mast__emblem" logoUrl={show?.logoUrl} clubName={clubName} />
        <div className="mz-mast__name">
          <FittedText
            as="p"
            className="mz-mast__title"
            text={clubName}
            max={60}
            phoneMax={30}
            maxHeight={130}
          />
          <p className="mz-mast__edition">The Club Edition{edition && ` \u00b7 ${edition}`}</p>
        </div>
      </div>

      <div className="mz-cover-grid">
        {coverImageUrl ? (
          <figure className="mz-art">
            <img src={coverImageUrl} alt={`${showName} cover photograph`} />
            {coverCaption && <figcaption>{coverCaption}</figcaption>}
          </figure>
        ) : (
          <div className={`mz-typeart${date?.cross ? ' mz-typeart--cross' : ''}`}>
            <img src="/landing/scent-dog.svg" alt="" loading="lazy" />
            {date && (
              <p className={`mz-typeart__days${date.cross ? ' mz-typeart__days--cross' : ''}`}>
                {date.cross ? `${date.top} \u2013 ${date.middle}` : date.middle}
              </p>
            )}
            {date && (
              <p className="mz-typeart__month">
                {date.cross ? date.bottom : date.top}
                {show?.city && ` in ${show.city}`}
              </p>
            )}
          </div>
        )}

        <div className="mz-story">
          <p className="mz-kicker">{licenseLanguage}</p>
          <FittedText className="mz-story__title" text={showName} max={64} phoneMax={38} />
          <dl className="mz-ruled">
            {date && (
              <div>
                <dt>Dates</dt>
                <dd>{datesLine(date)}</dd>
              </div>
            )}
            {place && (
              <div>
                <dt>Place</dt>
                <dd>{place}</dd>
              </div>
            )}
          </dl>
          <p className="mz-status">
            <strong>{status}</strong>
            {entryLimit ? <span>Limited to {entryLimit} entries</span> : null}
          </p>
          <div className="mz-actions">
            {canEnterOnline && (
              <a ref={enterRef} className="mz-enter" href={entryWizardUrl}>
                {enterLabel}
              </a>
            )}
            <SeeClassesLink href={classesHref} label="See classes" />
          </div>
          <PremiumDownloadSection show={show} className="mz-story__premium" />
        </div>
      </div>

      <ul className="mz-coverlines">
        {trialsCount > 0 && (
          <li>
            <b>
              {trialsCount} {trialsCount === 1 ? 'trial' : 'trials'}
            </b>
            {date && (date.cross ? `${date.top} to ${date.middle}` : `${date.top} ${date.middle}`)}
          </li>
        )}
        {fee && (
          <li>
            <b>{fee.amount}</b>
            {fee.unit}
          </li>
        )}
        {closeDay && (
          <li>
            <b>
              {countdown.closeAhead ? 'Closes' : 'Closed'} {closeDay}
            </b>
            {closeTime}
          </li>
        )}
      </ul>
    </header>
  );
}
