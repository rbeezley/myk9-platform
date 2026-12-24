/**
 * MYK9-3404: the Headline front page. The club, whether you can still enter, the show's name as
 * the headline, what is offered, the four facts, then the two actions.
 */
import type { ReactNode, Ref } from 'react';
import { ClubEmblem } from '@/features/_shared/landing/ClubEmblem';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
  useShowWaitlist,
} from '@/features/_shared/landing/showWaitlistContext';
import type { HeroFee } from '@/features/_shared/landing/heroFacts';
import type { HeritageLandingData } from '@/features/heritage/landing/types';
import { gazetteShortDates } from '@/features/gazette/lead';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { entryMomentLabel } from './headlineLandingDates';
import { formatDateInTimezone } from '@/features/heritage/landing/utils/dateFormat';

interface HeadlineHeroProps {
  data: HeritageLandingData;
  logoUrl?: string | null | undefined;
  fee: HeroFee | null;
  /** "Tulsa, OK" and the street lines under it. */
  venue: string | null;
  venueDetail: readonly string[];
  /** "Container, Interior" and "Novice to Master"; either may be ''. */
  elementsLabel: string;
  levelsLabel: string;
  classesHref: string | null;
  canEnterOnline: boolean;
  countdown: { days: number; closed: boolean; closeAhead: boolean };
  enterRef?: Ref<HTMLAnchorElement> | undefined;
  /** The published premium's download link. */
  premium?: ReactNode;
}

/** "$30.00" reads as "$30" at headline size; other amounts keep their cents. */
const wholeDollars = (amount: string) => amount.replace(/\.00$/, '');

function closesIn(days: number): string {
  if (days < 1) return 'closes in less than a day';
  return `closes in ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** The last word takes the marker, then the club's full stop. */
function Title({ name }: { name: string }) {
  const cut = name.lastIndexOf(' ') + 1;
  return (
    <h1 className={name.length > 44 ? 'hd-title hd-title--long' : 'hd-title'}>
      {name.slice(0, cut)}
      <span className="hd-title__last">
        <span className="hd-title__mark">{name.slice(cut)}</span>
        <span className="hd-title__stop">.</span>
      </span>
    </h1>
  );
}

export function HeadlineHero({
  data,
  logoUrl,
  fee,
  venue,
  venueDetail,
  elementsLabel,
  levelsLabel,
  classesHref,
  canEnterOnline,
  countdown,
  enterRef,
  premium,
}: HeadlineHeroProps) {
  const pending = usePendingEntryCopy();
  const enterLabel = useEntryCtaLabel('Enter This Show');
  const openStatus = useOpenStatusLabel('Entries are open');
  // A waitlist can close before entries do, so it gets no day count.
  const waitlisted = useShowWaitlist();
  const trialCount = data.trials.length;
  const dates = gazetteShortDates(data.trialStartDate, data.trialEndDate);
  const offered = [elementsLabel, levelsLabel].filter(Boolean).join(' · ');
  // A passed or cancelled close never reads as still pending (MYK9-3349).
  const close =
    data.entryCloseDate && countdown.closeAhead
      ? {
          day:
            data.entryWindow?.close?.day ??
            formatDateInTimezone(data.entryCloseDate, data.timezone, 'short'),
          time: data.entryWindow?.close?.clockWithZone,
        }
      : null;

  return (
    <header className="hd-hero" id="overview">
      <p className="hd-hero__club">
        <ClubEmblem logoUrl={logoUrl} clubName={data.clubName} className="hd-hero__emblem" />
        <span>{data.clubName}</span>
      </p>
      <p className="hd-hero__status">
        {canEnterOnline ? (
          !waitlisted && countdown.closeAhead && data.entryCloseDate ? (
            `${openStatus} · ${closesIn(countdown.days)}`
          ) : (
            openStatus
          )
        ) : countdown.closed ? (
          <LateEntryContact lead="Entries are closed for this show. " />
        ) : (
          pending.sentence
        )}
      </p>
      <Title name={data.showName?.trim() || 'Scent Work Trial'} />
      <p className="hd-hero__licence">
        {data.licenseLanguage}
        {trialCount > 0 && ` · ${trialCount} ${trialCount === 1 ? 'trial' : 'trials'}`}
      </p>
      {offered && <p className="hd-hero__offered">{offered}</p>}

      <dl className="hd-facts">
        <div className="hd-facts__when">
          <dt>When</dt>
          <dd>
            <strong>{dates?.value ?? TO_BE_ANNOUNCED_LABEL}</strong>
            {dates && <span>{dates.detail.split(', ').at(-1)}</span>}
          </dd>
        </div>
        <div className="hd-facts__where">
          <dt>Where</dt>
          <dd>
            <strong>{venue ?? TO_BE_ANNOUNCED_LABEL}</strong>
            {venueDetail.map(line => (
              <span key={line}>{line}</span>
            ))}
          </dd>
        </div>
        {fee && (
          <div className="hd-facts__fee">
            <dt>Entry fee</dt>
            <dd>
              <strong>{wholeDollars(fee.amount)}</strong>
              <span>{fee.classesDiffer ? 'some classes differ' : 'per dog, per class'}</span>
              {fee.dayOf && <span>{wholeDollars(fee.dayOf)} day of the trial</span>}
            </dd>
          </div>
        )}
        {close && (
          <div className="hd-facts__closes">
            <dt>Closes</dt>
            <dd>
              <strong>{close.day}</strong>
              {close.time && <span>{close.time}</span>}
            </dd>
          </div>
        )}
      </dl>

      <div className="hd-hero__actions">
        {canEnterOnline && (
          <a ref={enterRef} className="hd-hero__enter" href={data.entryWizardUrl}>
            {enterLabel}
          </a>
        )}
        <SeeClassesLink
          href={countdown.closed || pending.kind === 'cancelled' ? null : classesHref}
          label="See Classes"
          className="hd-hero__see"
          style={{ minHeight: 56, opacity: 1, textDecoration: 'none', fontSize: 17 }}
        />
      </div>
      {!canEnterOnline && !countdown.closed && countdown.closeAhead && data.entryCloseDate && (
        <p className="hd-hero__note">Closes {entryMomentLabel(data, 'close')}</p>
      )}
      <div className="hd-hero__links">{premium}</div>
    </header>
  );
}
