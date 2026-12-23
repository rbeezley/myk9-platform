import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import { entryFeeToday } from '@/components/shows/overview/quickInfoLabels';
import type { Show } from '@/types/show-types';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { OFFERED_CLASSES_ANCHOR } from '@/features/_shared/landing/offeredClasses';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import type { LandingData } from '@/features/_shared/landing/landingData';
import { buildVenueMapsUrls } from '@/utils/venueMaps';
import { buildDateBlock, type DateBlock } from '../showDates';
import { Emblem } from './Emblem';
import { Landscape } from './Landscape';

interface HeroProps {
  show: Show | null | undefined;
  data: LandingData;
  town: string | null;
  /** Empty when the show holds no address: no Directions link is offered then. */
  mapsTarget: string;
  classElements: string[];
  classesHref: string | null;
  canEnterOnline: boolean;
  entryClosed: boolean;
}

function DateStamp({ block }: { block: DateBlock }) {
  return (
    <div className="fgl-date" role="img" aria-label={block.label}>
      {block.month ? (
        <>
          <span>{block.month}</span>
          <b>{block.days}</b>
        </>
      ) : (
        block.ranges.map(range => (
          <b key={range} className="fgl-date-range">
            {range}
          </b>
        ))
      )}
      <span>{block.year}</span>
    </div>
  );
}

function EntryStatus({
  canEnterOnline,
  entryClosed,
  entryLimit,
}: {
  canEnterOnline: boolean;
  entryClosed: boolean;
  entryLimit: number | null;
}) {
  const openStatus = useOpenStatusLabel('Entries open');
  const pending = usePendingEntryCopy();
  const tone = canEnterOnline ? 'open' : entryClosed ? 'closed' : 'pending';
  return (
    <div className={`fgl-status fgl-status-${tone}`}>
      <span aria-hidden="true" className="fgl-status-mark">
        {tone === 'open' ? '✓' : tone === 'closed' ? '✕' : '…'}
      </span>
      <p>
        <strong>
          {tone === 'open' ? openStatus : tone === 'closed' ? 'Entries closed' : pending.nav}
        </strong>
        {tone === 'open' ? (
          <span>{formatEntryLimit(entryLimit)}</span>
        ) : tone === 'closed' ? (
          <LateEntryContact />
        ) : (
          <span>{pending.sentence}</span>
        )}
      </p>
    </div>
  );
}

/** The first screen: who and what, then when, where, cost, whether it is open, and how to enter. */
export function Hero({
  show,
  data,
  town,
  mapsTarget,
  classElements,
  classesHref,
  canEnterOnline,
  entryClosed,
}: HeroProps) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const cancelled = usePendingEntryCopy().kind === 'cancelled';
  const block = buildDateBlock(
    data.trials.map(trial => trial.date),
    data.trialStartDate,
    data.trialEndDate
  );
  const clubName = data.clubKnown === false ? null : data.clubName;
  // MYK9-3179: the headline is the price checkout charges today, by the shared charging rule.
  // data.fees lists the pre-entry price first and the higher one second.
  const tier = show
    ? entryFeeToday(show, data.entryWindow?.timeZone ?? data.timezone)?.tier
    : undefined;
  const fee = data.fees[tier && tier !== 'pre_entry' ? 1 : 0] ?? data.fees[0];
  const otherFees = data.fees.filter(item => item !== fee);
  const close = cancelled ? null : data.entryWindow?.close;
  const trialCount = data.trials.length;

  return (
    <header className="fgl-hero">
      <div className="fgl-masthead">
        <Emblem logoUrl={show?.logoUrl} clubName={clubName} place={town} className="fgl-emblem" />
        <div className="fgl-title">
          <p className="fgl-club">{data.clubName}</p>
          <h1>{data.showName || 'Untitled Trial'}</h1>
          <p className="fgl-registry">
            {data.licenseLanguage}
            {trialCount > 0 ? ` · ${trialCount} trial${trialCount === 1 ? '' : 's'}` : ''}
          </p>
        </div>
      </div>

      <div className="fgl-scene">
        {data.coverImageUrl ? (
          <img src={data.coverImageUrl} alt="" />
        ) : (
          <Landscape seed={data.clubName} />
        )}
        <svg
          className="fgl-curve"
          viewBox="0 0 1366 34"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M0 34V18Q140 2 300 16T640 14T980 18T1366 8V34z" />
        </svg>
      </div>

      <div className="fgl-board">
        <div className="fgl-where">
          {block && <DateStamp block={block} />}
          <div>
            {block && <p className="fgl-weekdays">{block.weekdays}</p>}
            {town && <p className="fgl-town">{town}</p>}
            <p>{data.venueAddress}</p>
            {mapsTarget && (
              <a
                className="fgl-link"
                href={buildVenueMapsUrls(mapsTarget).directionsUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Directions
              </a>
            )}
          </div>
        </div>

        <div className="fgl-entry">
          <EntryStatus
            canEnterOnline={canEnterOnline}
            entryClosed={entryClosed}
            entryLimit={data.entryLimit}
          />
          {(fee || close) && (
            <dl className="fgl-money">
              {fee && (
                <div>
                  <dt>{fee.label}, per dog, per class</dt>
                  <dd>{fee.amount}</dd>
                  {otherFees.map(other => (
                    <dd key={other.label} className="fgl-money-note">
                      {other.label}: {other.amount}
                    </dd>
                  ))}
                </div>
              )}
              {close && (
                <div>
                  <dt>{entryClosed ? 'Entries closed' : 'Entries close'}</dt>
                  <dd>{close.day}</dd>
                  <dd className="fgl-money-note">{close.clockWithZone}</dd>
                </div>
              )}
            </dl>
          )}
          <div className="fgl-actions">
            {canEnterOnline && (
              <a className="fgl-button fgl-desktop-only" href={data.entryWizardUrl}>
                {enterLabel}
              </a>
            )}
            {classesHref && (
              <a className="fgl-link fgl-desktop-only" href={classesHref}>
                See classes
              </a>
            )}
            <PremiumDownloadSection show={show} className="fgl-premium" />
          </div>
        </div>

        {classElements.length > 0 && (
          <div className="fgl-glance">
            <h2>Classes offered</h2>
            <ul>
              {classElements.map(element => (
                <li key={element}>{element}</li>
              ))}
            </ul>
            <a className="fgl-link" href={`#${OFFERED_CLASSES_ANCHOR}`}>
              See every class
            </a>
          </div>
        )}
      </div>
    </header>
  );
}
