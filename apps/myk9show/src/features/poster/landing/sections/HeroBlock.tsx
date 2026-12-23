import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import type { RefObject } from 'react';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { formatEntryCount } from '@/features/_shared/landing/entryCount';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import type { PosterFee } from '../types';
import { buildDateBlock } from '@/features/_shared/landing/dateBlock';
import { formatDateInTimezone } from '../utils/dateFormat';

export interface HeroBlockProps {
  clubName: string;
  logoUrl?: string | null | undefined;
  showName: string;
  showSubtitle: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  venueCity: string | null;
  venueLine: string | null;
  fee: PosterFee | undefined;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  timezone: string;
  entryCount: number | null;
  entryLimit: number | null;
  coverImageUrl: string | null;
  entryWizardUrl: string;
  classesHref: string | null;
  canEnterOnline: boolean;
  entryClosed: boolean;
  /** The stub's Enter button, so the strip can offer its own once this one scrolls away. */
  enterRef?: RefObject<HTMLAnchorElement | null>;
}

function capacityNote(count: number | null, limit: number | null): string | null {
  if (count == null) return null;
  return limit != null
    ? `${formatEntryCount(count)} / ${limit} claimed`
    : `${formatEntryCount(count)} entered`;
}

/** MYK9-3366 Poster D: the framed bill: presenter, name, date block, photo or dog, ticket stub. */
export function HeroBlock({
  clubName,
  logoUrl,
  showName,
  showSubtitle,
  trialStartDate,
  trialEndDate,
  venueCity,
  venueLine,
  fee,
  entryCloseDate,
  entryWindow,
  timezone,
  entryCount,
  entryLimit,
  coverImageUrl,
  entryWizardUrl,
  classesHref,
  canEnterOnline,
  entryClosed,
  enterRef,
}: HeroBlockProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const date = buildDateBlock(trialStartDate, trialEndDate);
  const closes =
    entryCloseDate && countdown.closeAhead
      ? [
          entryWindow?.close?.day ?? formatDateInTimezone(entryCloseDate, timezone, 'short'),
          entryWindow?.close?.clockWithZone ??
            formatDateInTimezone(entryCloseDate, timezone, 'time'),
        ]
          .filter(Boolean)
          .join(', ')
      : null;
  const openStatus = useOpenStatusLabel('Entries open');
  const status = canEnterOnline ? openStatus : entryClosed ? 'Entries closed' : pending.nav;
  const capacity = capacityNote(entryCount, entryLimit);

  return (
    <header className="po-hero">
      <div className="po-frame">
        <span className="po-stars po-stars--left" aria-hidden="true">
          &#9733; &#9733; &#9733;
        </span>
        <span className="po-stars po-stars--right" aria-hidden="true">
          &#9733; &#9733; &#9733;
        </span>
        <div className="po-presents">
          <ClubEmblem className="po-crest" logoUrl={logoUrl} clubName={clubName} />
          <p>
            {clubName} <em>presents</em>
          </p>
        </div>
        <FittedText className="po-title" text={showName} max={82} phoneMax={46} maxHeight={200} />
        <p className="po-ribbon">{showSubtitle}</p>

        <div className={`po-stage${date ? '' : ' po-stage--undated'}`}>
          {date && (
            <div className={`po-dateblock${date.cross ? ' po-dateblock--cross' : ''}`}>
              {date.cross ? (
                <>
                  <b>{date.top}</b>
                  <i>to</i>
                  <b>{date.middle}</b>
                </>
              ) : (
                <>
                  <span>{date.top}</span>
                  <b>{date.middle}</b>
                </>
              )}
              <span>{date.bottom}</span>
            </div>
          )}

          {coverImageUrl ? (
            <figure className="po-art">
              <img src={coverImageUrl} alt="" />
            </figure>
          ) : (
            <div className="po-emblem" aria-hidden="true">
              <div className="po-badge">
                <img src="/landing/scent-dog.svg" alt="" loading="lazy" />
              </div>
            </div>
          )}

          <aside className="po-stub">
            <p className="po-status">
              <strong>{status}</strong>
              {capacity && <span>{capacity}</span>}
            </p>
            <dl>
              {(venueCity || venueLine) && (
                <div>
                  <dt>Where</dt>
                  <dd>
                    {venueCity}
                    {venueLine && <small>{venueLine}</small>}
                  </dd>
                </div>
              )}
              {fee && (
                <div className="po-price">
                  <dt>Entry</dt>
                  <dd>
                    {fee.amount}
                    {fee.sub && <small> {fee.sub}</small>}
                  </dd>
                </div>
              )}
              {closes && (
                <div>
                  <dt>Closes</dt>
                  <dd>{closes}</dd>
                </div>
              )}
            </dl>
            <div className="po-actions">
              {canEnterOnline && (
                <a ref={enterRef} className="po-enter" href={entryWizardUrl}>
                  {enterLabel}
                </a>
              )}
              <SeeClassesLink href={classesHref} label="See classes" />
            </div>
          </aside>
        </div>
      </div>
    </header>
  );
}
