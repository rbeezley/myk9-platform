import { HeadlineHero } from './HeadlineHero';
import { buildOfferedClasses } from '@/features/_shared/landing/offeredClasses';
import { heroFacts } from '@/features/_shared/landing/heroFacts';
import { clubTheme } from '@/features/_shared/landing/clubTheme';
import { useScrolledUnder } from '@/features/_shared/hooks/useScrolledUnder';
import { headlineColors } from '../tokens';
import { useEntryCtaLabel } from '@/features/_shared/landing/showWaitlistContext';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { CANCELLED_COPY } from '@/features/_shared/landing/pendingEntryCopy';
import { HeadlineRosterStatus } from './HeadlineRosterStatus';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import type { EntryPendingReason } from '@/utils/entryStatusUtils';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { useEffect, type CSSProperties, type Ref } from 'react';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { useHeritageLandingData } from '@/features/heritage/landing/useHeritageLandingData';
import type { HeritageLandingData } from '@/features/heritage/landing/types';
import { formatJourneyDate } from '@/features/heritage/landing/utils/dateFormat';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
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
import { entryMomentLabel, shortDate } from './headlineLandingDates';
import '../headline.css';
import '../headline-detail.css';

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

/**
 * MYK9-3874: the panel is for named judges only. With none assigned the class list above already
 * says "Judge to be announced", and a loading or failed read claims nothing.
 */
function hasJudgePanel(data: HeritageLandingData): boolean {
  return (data.judgesState ?? 'ready') === 'ready' && data.judges.length > 0;
}

function HeadlineNav({
  data,
  canEnterOnline,
  entryClosed,
  showCta,
  navRef,
}: {
  data: HeritageLandingData;
  canEnterOnline: boolean;
  entryClosed: boolean;
  /** False while the front page's Enter button is on screen: the page offers one at a time. */
  showCta: boolean;
  navRef: Ref<HTMLElement>;
}) {
  const enterLabel = useEntryCtaLabel('Enter This Show');
  const pending = usePendingEntryCopy();
  return (
    <>
      <div className="hd-topbar" />
      <nav
        ref={navRef}
        className={canEnterOnline ? 'hd-nav' : 'hd-nav hd-nav--status'}
        aria-label="Show sections"
      >
        <div className="hd-nav-inner">
          <div className="hd-nav-links">
            <a href="#particulars">Details</a>
            {hasJudgePanel(data) && <a href="#judges">Judges</a>}
            <a href="#roster">Entry status</a>
            <a href="#schedule">Schedule</a>
          </div>
          {!canEnterOnline ? (
            // A full show is a statement, not a disabled button (MYK9-3490).
            <span
              className={!entryClosed && pending.kind === 'full' ? 'hd-nav-state' : 'hd-nav-cta'}
            >
              {entryClosed ? 'Entries closed' : pending.nav}
            </span>
          ) : (
            showCta && (
              <a className="hd-nav-cta" href={data.entryWizardUrl}>
                {enterLabel}
              </a>
            )
          )}
        </div>
      </nav>
    </>
  );
}

function Judges({ data }: { data: HeritageLandingData }) {
  if (!hasJudgePanel(data)) return null;
  const judges = data.judges;

  return (
    <section className="hd-section" id="judges">
      <SectionHead
        index={1}
        kicker="Approved judging panel"
        title={(data.judgesComplete ?? true) ? 'The bench is set.' : 'Some judges to be announced.'}
      />
      <div className="hd-judges">
        {judges.map(judge => (
          <div className="hd-judge" key={judge.id}>
            <div className="role">{joinOrFallback(judge.trials, 'Trials to be announced')}</div>
            <h3 className="name">{judge.name}</h3>
            <div className="city">{judge.city ?? 'Assignment details will be posted here'}</div>
            {judge.elements.length > 0 && (
              <div className="panel">
                <span className="panel-label">Element panel</span>
                {judge.elements.join(', ')}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function Particulars({ data, index }: { data: HeritageLandingData; index: number }) {
  return (
    <section className="hd-section" id="particulars">
      <SectionHead index={index} kicker="Before you enter" title="Entry details.">
        <p className="hd-prose">{data.welcomeText ?? data.showSubtitle}</p>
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
  index,
}: {
  data: HeritageLandingData;
  canEnterOnline: boolean;
  entryClosed: boolean;
  index: number;
}) {
  const hasLimit = typeof data.entryLimit === 'number' && data.entryLimit > 0;
  const pct = entryCapacityPercent(data.entryCount, data.entryLimit);
  return (
    <section className="hd-section" id="roster">
      <SectionHead index={index} kicker="Live status" title="Entry status at a glance." />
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
              Entries received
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

  // The strip offers Enter only once the front page's button has gone under it.
  const {
    targetRef: enterRef,
    barRef: stripRef,
    under: enterScrolledAway,
  } = useScrolledUnder<HTMLAnchorElement>(canEnterOnline);
  const hero = heroFacts(show, data, buildOfferedClasses(show));
  // Section numbers close up when there is no judge panel.
  const first = hasJudgePanel(data) ? 2 : 1;
  const accent = clubTheme(show?.accentColor, headlineColors.accent, headlineColors.paper);
  const themeVars = {
    '--hd-accent': accent.ink,
    '--hd-fill': accent.fill,
    '--hd-on-fill': accent.onFill,
    '--hd-accent-rule': show?.accentColor ? accent.fill : headlineColors.rule,
  } as CSSProperties;

  return (
    <div data-headline className="hd-shell" style={themeVars}>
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

      <HeadlineNav
        data={data}
        canEnterOnline={canEnterOnline}
        entryClosed={entryClosed}
        showCta={enterScrolledAway}
        navRef={stripRef}
      />
      <main>
        <HeadlineHero
          data={data}
          logoUrl={show?.logoUrl}
          fee={hero.fee}
          venue={hero.venue}
          venueDetail={hero.venueDetail}
          elementsLabel={hero.elementsLabel}
          levelsLabel={hero.levelsLabel}
          classesHref={classesHref}
          canEnterOnline={canEnterOnline}
          countdown={entryCountdown}
          enterRef={enterRef}
          premium={<PremiumDownloadSection show={show} />}
        />
        <OfferedClassesSection show={show} className="hd-section" title="Trials and judges" />
        <Judges data={data} />
        <Particulars data={data} index={first} />
        <WithdrawalPolicySection showId={show?.id} className="hd-section" />
        <ScoutingStatementSection statement={data.scoutingStatement} className="hd-section" />
        <Roster
          data={data}
          canEnterOnline={canEnterOnline}
          entryClosed={entryClosed}
          index={first + 1}
        />
        <ScheduleAndPlan data={data} index={first + 2} />
        <Officers data={data} index={first + 3} />
        <FinalCta data={data} canEnterOnline={canEnterOnline} entryClosed={entryClosed} />
      </main>
      <Footer data={data} />

      {/* MYK9-633: last child, after the footer (see StickyEntryCtaBar). */}
      <StickyEntryCtaBar
        entryWizardUrl={data.entryWizardUrl}
        canShowEntryCta={canEnterOnline}
        heroCtaScrolledAway={enterScrolledAway}
        surface={{
          background: 'var(--hd-ink)',
          buttonBackground: 'var(--hd-fill)',
          buttonColor: 'var(--hd-on-fill)',
          fontWeight: 700,
          fontSize: 15,
        }}
      />
    </div>
  );
}
