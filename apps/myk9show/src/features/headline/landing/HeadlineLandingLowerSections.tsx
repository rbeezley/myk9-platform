import { useShowWaitlist, WAITLIST_SENTENCE } from '@/features/_shared/landing/showWaitlistContext';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import type { HeritageLandingData } from '@/features/heritage/landing/types';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { SectionHead } from './HeadlineLandingPrimitives';
import { entryMomentLabel, formatDateRange } from './headlineLandingDates';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

export function ScheduleAndPlan({ data, index }: { data: HeritageLandingData; index: number }) {
  const cards = [
    ...data.accommodations.map((item, position) => ({
      num: item.type ?? `Hotel · ${String(position + 1).padStart(2, '0')}`,
      title: item.name,
      meta: [item.address, item.phone].filter(Boolean).join(' · '),
      info: item.url ?? 'More details will be posted by the club.',
    })),
    data.hospitalityNotes
      ? {
          num: 'Hospitality',
          title: 'On-site hospitality',
          meta: 'Trial weekend',
          info: data.hospitalityNotes,
        }
      : null,
    data.awardsDescription
      ? {
          num: 'Awards',
          title: 'Awards offered',
          meta: 'Presented at the trial',
          info: data.awardsDescription,
        }
      : null,
    data.venueAddress
      ? {
          num: 'Venue',
          title: data.venueName ?? 'Trial venue',
          meta: data.venueAddress,
          info: 'Check-in and crating details will be posted by the club.',
        }
      : null,
  ].filter((item): item is { num: string; title: string; meta: string; info: string } =>
    Boolean(item)
  );

  return (
    <section className="hd-section" id="schedule">
      <SectionHead index={index} kicker="Schedule · Lodging · Venue" title="Plan the trip.">
        <p className="hd-prose">
          {data.houseRulesNotes ??
            'Show hours, travel planning, hospitality, awards, and venue notes are collected here for a fast pre-entry scan.'}
        </p>
      </SectionHead>
      <div className="hd-cards-grid">
        {cards.slice(0, 6).map(card => (
          <div className="hd-card" key={`${card.num}-${card.title}`}>
            <div className="num">{card.num}</div>
            <h3 className="title">{card.title}</h3>
            <div className="meta">{card.meta || 'Details to be announced'}</div>
            <div className="info">{card.info}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Officers({ data, index }: { data: HeritageLandingData; index: number }) {
  const officers = [
    ...data.officers,
    data.secretaryName ? { title: 'Trial Secretary', name: data.secretaryName } : null,
  ].filter((officer): officer is { title: string; name: string } => Boolean(officer));

  if (officers.length === 0) return null;

  return (
    <section className="hd-section" id="who">
      <SectionHead index={index} kicker="Officers · Trial committee" title="Who's running this." />
      <div className="hd-officers">
        {officers.map(officer => (
          <div className="o" key={`${officer.title}-${officer.name}`}>
            <div className="role">{officer.title}</div>
            <div className="name">{officer.name}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function FinalCta({
  data,
  canEnterOnline = true,
  entryClosed = false,
}: {
  data: HeritageLandingData;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}) {
  const pending = usePendingEntryCopy();
  const waitlist = useShowWaitlist();
  const countdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);

  return (
    <section className="hd-final">
      <div className="hd-final-inner">
        <div>
          {/* Gate on countdown.closed (not just entryCloseDate presence) so a
              past close date doesn't keep reading as still-pending after close. */}
          {countdown.closeAhead && (
            <div className="hd-final-tag">Closing {entryMomentLabel(data, 'close')}</div>
          )}
          <h2>
            {canEnterOnline ? (
              <>
                Get your dog
                <br />
                <span className="accent">
                  {waitlist ? 'on the waitlist.' : 'on the entry list.'}
                </span>
              </>
            ) : entryClosed ? (
              <>
                Entries are
                <br />
                <span className="accent">closed.</span>
              </>
            ) : (
              <>
                {pending.headlineLead}
                <br />
                <span className="accent">{pending.headlineAccent}.</span>
              </>
            )}
          </h2>
          <p className="hd-final-sub">
            {canEnterOnline && waitlist ? (
              `The show is full. ${WAITLIST_SENTENCE}`
            ) : canEnterOnline ? (
              <>
                {data.entryLimit ? `Entry limit: ${formatEntryLimit(data.entryLimit)}. ` : ''}
                {data.entryLimit
                  ? 'Entries are accepted through myK9Show until the closing date or the entry limit is reached.'
                  : 'Entries are accepted through myK9Show until the closing date.'}
              </>
            ) : entryClosed ? (
              <LateEntryContact />
            ) : (
              pending.sub
            )}
          </p>
        </div>
        <div className="hd-final-side">
          <div className="l">Online entry</div>
          <div className="v">{data.showName}</div>
          {/* MYK9-633 round 2: the button here duplicated the header nav's
              "Enter this show" link; the page's entry actions are the front
              page's button, the nav's once that scrolls away, and the
              mobile-only sticky bar.
              MYK9-1438: the "why entry isn't available" helper card that
              followed repeated the .hd-final-sub sentence above, so it is
              gone; this card is information-only. */}
        </div>
      </div>
    </section>
  );
}

export function Footer({ data }: { data: HeritageLandingData }) {
  return (
    <footer className="hd-footer">
      <div className="hd-footer-inner">
        <div className="col">
          <h4>{data.clubName}</h4>
          <p>{data.memberClubLanguage}</p>
        </div>
        <div className="col">
          <h4>Trial Secretary</h4>
          <p>
            {data.secretaryName ??
              (data.secretaryKnownNone ? 'The club has not listed a secretary yet.' : '')}
          </p>
          {data.secretaryEmail && (
            <a href={`mailto:${data.secretaryEmail}`}>{data.secretaryEmail}</a>
          )}
        </div>
        <div className="col">
          <h4>Published via myK9Show</h4>
          <p>{data.showName}</p>
        </div>
      </div>
      <div className="hd-footer-fine">
        <span>{data.clubName}</span>
        <span>{formatDateRange(data)}</span>
        <span>{data.licenseLanguage}</span>
      </div>
    </footer>
  );
}
