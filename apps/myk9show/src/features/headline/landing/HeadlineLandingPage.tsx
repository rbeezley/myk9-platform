import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { CANCELLED_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { HeadlineRosterStatus } from './HeadlineRosterStatus';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { useEffect } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { useHeritageLandingData } from '@/features/heritage/landing/useHeritageLandingData';
import type { HeritageLandingData } from '@/features/heritage/landing/types';
import { formatJourneyDate } from '@/features/heritage/landing/utils/dateFormat';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { publicClassesHref } from '@/features/_shared/publicClassesHref';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { OfferedClassesSection } from '@/features/_shared/landing/OfferedClassesSection';
import { WithdrawalPolicySection } from '@/features/_shared/landing/WithdrawalPolicySection';
import { RecordingFeeLine } from '@/features/_shared/landing/RecordingFeeLine';
import { ScoutingStatementSection } from '@/features/_shared/landing/ScoutingStatementSection';
import { PremiumDownloadSection } from '@/features/_shared/landing/PremiumDownloadSection';
import { entryCapacityPercent, formatEntryCount } from '@/features/_shared/landing/entryCount';
import { StickyEntryCtaBar } from '@/features/_shared/landing/StickyEntryCtaBar';
import { ensureHeadlineFontsLoaded } from '../fonts';
import { FinalCta, Footer, Officers, ScheduleAndPlan } from './HeadlineLandingLowerSections';
import { SectionHead } from './HeadlineLandingPrimitives';
import { entryMomentLabel, formatDateRange, shortDate } from './headlineLandingDates';
import '../headline.css';
import '../headline-detail.css';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

interface HeadlineLandingPageProps {
  show: Show | null | undefined;
  trial: Trial | null | undefined;
  allTrials: Trial[];
  hasEntryClassInventory?: boolean | null;
  /** True when the entry window has not opened yet. */
  entryPendingReason?: EntryPendingReason | undefined;
}

function formatTimezoneName(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      timeZoneName: 'long',
    }).formatToParts(new Date());
    return parts.find(part => part.type === 'timeZoneName')?.value ?? timezone;
  } catch {
    return timezone;
  }
}

function feeAmountParts(amount: string): { dollars: string; cents: string } {
  const match = amount.match(/^(\$?\d+)(\.\d{2})?$/);
  return { dollars: match?.[1] ?? amount, cents: match?.[2] ?? '' };
}

function joinOrFallback(items: string[], fallback: string): string {
  const present = items.filter(Boolean);
  return present.length > 0 ? present.join(' · ') : fallback;
}

function getHeroTitleParts(showName: string | null | undefined): {
  base: string;
  suffix: string | null;
} {
  const base = showName?.trim() || 'Scent Work';
  return /\btrial\b/i.test(base) ? { base, suffix: null } : { base, suffix: 'Trial' };
}

function HeadlineNav({
  data,
  canEnterOnline = true,
  entryClosed = false,
}: {
  data: HeritageLandingData;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}) {
  const enterLabel = useEntryCtaLabel('Enter this show');
  const pending = usePendingEntryCopy();
  return (
    <>
      <div className="hd-topbar" />
      <nav className="hd-nav" aria-label="Show sections">
        <div className="hd-nav-inner">
          <a className="hd-nav-mark" href="#overview">
            {data.clubName}
            <span className="mono">{data.showName}</span>
          </a>
          {/* MYK9-633 round 2: dropped the "Enter" section-anchor — it
              scrolled to the final band, which is now informational-only
              (its CTA button was the duplicate this issue removed), so the
              link sat right next to the real "Enter this show" CTA and
              promised an action the target no longer has. */}
          <div className="hd-nav-links">
            <a href="#judges">Judges</a>
            <a href="#particulars">Details</a>
            <a href="#roster">Entry status</a>
            <a href="#schedule">Schedule</a>
          </div>
          {canEnterOnline ? (
            <a className="hd-nav-cta" href={data.entryWizardUrl}>
              {enterLabel}
            </a>
          ) : (
            <span className="hd-nav-cta">{entryClosed ? 'Entries closed' : pending.nav}</span>
          )}
        </div>
      </nav>
    </>
  );
}

function Hero({
  data,
  classesHref,
  canEnterOnline = true,
  entryClosed = false,
}: {
  data: HeritageLandingData;
  classesHref: string | null;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const totalRuns = formatEntryLimit(data.entryLimit);
  const title = getHeroTitleParts(data.showName);

  return (
    <header className="hd-hero" id="overview">
      <div className="hd-hero-tag">{data.licenseLanguage}</div>
      <div className="hd-club-line">{data.clubName}</div>
      <h1 className="hd-title">
        {title.base}
        {title.suffix && (
          <>
            {' '}
            <span className="accent">{title.suffix}</span>
          </>
        )}
        <span className="mark">.</span>
      </h1>
      <p className="hd-subtitle">
        {data.welcomeText ??
          `${data.showSubtitle}. Dates, judges, fees, schedule, venue notes, and entry details in one place.`}
      </p>

      <div className="hd-hero-grid">
        <div>
          <div className="l">When</div>
          <div className="v">{formatDateRange(data)}</div>
        </div>
        <div>
          <div className="l">Where</div>
          <div className="v">{data.venueName ?? data.venueAddress}</div>
        </div>
        <div>
          <div className="l">Trials</div>
          <div className="v">{data.trials.length || TO_BE_ANNOUNCED_LABEL}</div>
        </div>
        <div>
          <div className="l">Capacity</div>
          <div className="v">{totalRuns}</div>
        </div>
      </div>

      <div className="hd-hero-bottom">
        <div className="hd-cta-stack">
          {/* MYK9-633: this hero used to repeat the header nav's "Enter this
              show" CTA. The header CTA is the page's one entry action, so
              this section never renders one — the copy explaining WHY entry
              isn't available yet still belongs here. */}
          {!canEnterOnline && (
            <span className="hd-cta hd-cta-disabled">
              {entryClosed ? (
                <>
                  <LateEntryContact lead="Entries are closed for this show. " />
                </>
              ) : (
                pending.sentence
              )}
            </span>
          )}
          <a className="hd-cta ghost" href="#particulars">
            Review details
          </a>
          <SeeClassesLink href={entryClosed || pending.kind === 'cancelled' ? null : classesHref} />
          {/* Gate on countdown.closed (not just entryCloseDate presence) so a past
              close date doesn't keep reading as still-pending after close. */}
          {countdown.closeAhead && (
            <span className="hd-cta-meta">Closes {entryMomentLabel(data, 'close')}</span>
          )}
        </div>

        {countdown.hasTarget && countdown.closeAhead && (
          <div className="hd-ticker" aria-label="Countdown to entries close">
            <div className="pre">Closing in</div>
            {[
              ['d', countdown.days],
              ['h', countdown.hours],
              ['m', countdown.minutes],
              ['s', countdown.seconds],
            ].map(([label, value]) => (
              <div className="b" key={label}>
                <span className="n">{String(value).padStart(2, '0')}</span>
                <span className="l">{label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}

function Judges({ data }: { data: HeritageLandingData }) {
  // A loading or failed judge read is not "no judges": show nothing rather than the placeholder.
  if ((data.judgesState ?? 'ready') !== 'ready') return null;
  const judges = data.judges;

  return (
    <section className="hd-section" id="judges">
      <SectionHead
        index={1}
        kicker={judges.length > 0 ? 'Approved judging panel' : 'Judging panel'}
        title={
          judges.length === 0
            ? 'Judges to be announced.'
            : (data.judgesComplete ?? true)
              ? 'The bench is set.'
              : 'Some judges to be announced.'
        }
      />
      {judges.length > 0 && (
        <div className="hd-judges">
          {judges.map(judge => (
            <div className="hd-judge" key={judge.id}>
              <div className="role">{joinOrFallback(judge.trials, 'Trials to be announced')}</div>
              <h3 className="name">{judge.name}</h3>
              <div className="city">{judge.city ?? 'Assignment details will be posted here'}</div>
              <div className="panel">
                <span className="panel-label">Element panel</span>
                {joinOrFallback(judge.elements, 'Elements assigned by trial')}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Particulars({ data }: { data: HeritageLandingData }) {
  return (
    <section className="hd-section" id="particulars">
      <SectionHead index={2} kicker="Before you enter" title="Entry details.">
        <p className="hd-prose">{data.showSubtitle}</p>
      </SectionHead>
      <div
        className="landing-table-scroll"
        role="region"
        aria-label="Entry details table"
        tabIndex={0}
      >
        <table className="hd-detail-table">
          <tbody>
            <tr>
              <th>Sanctioning</th>
              <td>{data.licenseLanguage}</td>
            </tr>
            <tr>
              <th>Format</th>
              <td>
                {data.trials.length > 0
                  ? `${data.trials.length} trial${data.trials.length === 1 ? '' : 's'}`
                  : TO_BE_ANNOUNCED_LABEL}
              </td>
            </tr>
            <tr>
              <th>Entry limit</th>
              <td>
                <span className="accent">{formatEntryLimit(data.entryLimit)}</span>
              </td>
            </tr>
            <tr>
              <th>Opens</th>
              <td>{entryMomentLabel(data, 'open')}</td>
            </tr>
            <tr>
              <th>Closes</th>
              <td>
                <span className="accent">{entryMomentLabel(data, 'close')}</span>
              </td>
            </tr>
            <tr>
              <th>Confirmation</th>
              <td>{shortDate(data.confirmationDate, data.timezone)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {data.fees.length > 0 && (
        <>
          <div className="hd-h2-kicker">Entry fees</div>
          <div className="hd-fees">
            {data.fees.map(fee => {
              const parts = feeAmountParts(fee.amount);
              return (
                <div className="hd-fee" key={fee.label}>
                  <div className="l">{fee.label}</div>
                  <div className="n">
                    {parts.dollars}
                    {parts.cents && <span className="cents">{parts.cents}</span>}
                  </div>
                  <div className="sub">per dog, per class</div>
                </div>
              );
            })}
          </div>
        </>
      )}
      <RecordingFeeLine statement={data.recordingFee} />
      <ServiceFeeLineInline />
    </section>
  );
}

function Roster({
  data,
  canEnterOnline,
  entryClosed,
}: {
  data: HeritageLandingData;
  canEnterOnline: boolean;
  entryClosed: boolean;
}) {
  const entryPendingCancelled = usePendingEntryCopy().kind === 'cancelled';
  const hasLimit = typeof data.entryLimit === 'number' && data.entryLimit > 0;
  const pct = entryCapacityPercent(data.entryCount, data.entryLimit);
  return (
    <section className="hd-section" id="roster">
      <SectionHead index={3} kicker="Live status" title="Entry status at a glance." />
      <div className="hd-twocol">
        <div
          className="hd-capacity in"
          style={{ '--hd-capacity-pct': `${pct ?? 0}%` } as React.CSSProperties}
        >
          <div className="hd-capacity-head">
            <div className="nums">
              {formatEntryCount(data.entryCount)}
              {hasLimit && <span className="of">/{data.entryLimit}</span>}
            </div>
            <div className="lbl">
              {entryPendingCancelled ? 'Entries received' : 'Entries claimed'}
              <br />
              <span className="accent">
                {data.entryCount == null
                  ? 'Count unavailable'
                  : hasLimit && pct != null
                    ? `${pct}% full`
                    : formatEntryLimit(data.entryLimit)}
              </span>
            </div>
          </div>
          {pct != null && (
            <div className="bar">
              <div className="bar-fill" />
            </div>
          )}
          <div className="hd-capacity-foot">
            <div>{entryMomentLabel(data, 'open')}</div>
            <div>{entryMomentLabel(data, 'close')}</div>
          </div>
        </div>

        <div>
          <div className="hd-h2-kicker">Limits at a glance</div>
          <div
            className="landing-table-scroll"
            role="region"
            aria-label="Entry limits table"
            tabIndex={0}
          >
            <table className="hd-detail-table">
              <tbody>
                <tr>
                  <th>Entry limit</th>
                  <td>{formatEntryLimit(data.entryLimit)}</td>
                </tr>
                <tr>
                  <th>Status</th>
                  <td>
                    <HeadlineRosterStatus
                      canEnterOnline={canEnterOnline}
                      entryClosed={entryClosed}
                    />
                  </td>
                </tr>
                <tr>
                  <th>Times shown in</th>
                  <td>{formatTimezoneName(data.timezone)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {data.journeySteps.length > 0 && (
        <>
          <div className="hd-h2-kicker hd-spaced-kicker">The journey from here</div>
          <div className="hd-timeline in">
            {data.journeySteps.map((step, index) => (
              <div className={`step ${step.status}`} key={`${step.label}-${step.date}`}>
                <div className="num">{String(index + 1).padStart(2, '0')}</div>
                <div className="when">
                  {step.date ? formatJourneyDate(step.date, data.timezone) : TO_BE_ANNOUNCED_LABEL}
                </div>
                <div className="what">
                  {step.label}
                  <span className="desc">{step.description}</span>
                </div>
                <div className="status">{step.status === 'future' ? 'Upcoming' : step.status}</div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function HeadlineLandingPage({
  show,
  trial,
  allTrials,
  hasEntryClassInventory,
  entryPendingReason,
}: HeadlineLandingPageProps) {
  useEffect(() => {
    ensureHeadlineFontsLoaded();
  }, []);

  const data = useHeritageLandingData(show, trial, allTrials);
  const classesHref = publicClassesHref(show);
  const entryCountdown = useEntryCountdown(data.entryCloseDate, data.timezone, data.entryWindow);
  const entryClosed = entryCountdown.closed;
  // `entryPendingReason` matters as much as closed: a show whose entries open
  // months from now must not advertise an entry CTA that dead-ends.
  const canEnterOnline = hasEntryClassInventory !== false && !entryClosed && !entryPendingReason;

  return (
    <div data-headline className="hd-shell">
      <title>
        {data.clubName} · {data.showName}
      </title>
      <meta
        name="description"
        content={`${data.showName} — ${data.showSubtitle}. ${
          entryPendingReason === 'cancelled'
            ? CANCELLED_COPY.sentence
            : `Entries close ${entryMomentLabel(data, 'close')}.`
        }`}
      />
      <meta property="og:title" content={`${data.clubName} · ${data.showName}`} />
      <meta property="og:description" content={data.showSubtitle} />
      <meta property="og:type" content="event" />

      <HeadlineNav data={data} canEnterOnline={canEnterOnline} entryClosed={entryClosed} />
      <main>
        <Hero
          data={data}
          classesHref={classesHref}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
        />
        <Judges data={data} />
        <Particulars data={data} />
        <WithdrawalPolicySection showId={show?.id} className="hd-section" />
        <ScoutingStatementSection statement={data.scoutingStatement} className="hd-section" />
        <PremiumDownloadSection show={show} className="hd-section" />
        <Roster data={data} canEnterOnline={canEnterOnline} entryClosed={entryClosed} />
        <ScheduleAndPlan data={data} />
        <Officers data={data} />
        <OfferedClassesSection show={show} className="hd-section" />
        <FinalCta data={data} canEnterOnline={canEnterOnline} entryClosed={entryClosed} />
      </main>
      <Footer data={data} />

      {/* MYK9-633: last child, after the footer (see StickyEntryCtaBar). */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        surface={{
          background: 'var(--hd-ink)',
          buttonBackground: 'var(--hd-accent)',
          buttonColor: 'var(--hd-paper)',
          fontWeight: 700,
          fontSize: 15,
        }}
      />
    </div>
  );
}
