import type { ReactNode, Ref } from 'react';
import { FittedText } from '@/features/_shared/landing/FittedText';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { buildDateBlock } from '@/features/_shared/landing/dateBlock';
import type { HeroFee } from '@/features/_shared/landing/heroFacts';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import {
  useEntryCtaLabel,
  useOpenStatusLabel,
} from '@/features/_shared/landing/showWaitlistContext';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import { HeritageCrest } from '../../components/HeritageCrest';
import { HeritageOrnamentRule } from '../../components/HeritageOrnamentRule';
import { formatDateInTimezone } from '../utils/dateFormat';

interface HeroBlockProps {
  clubName: string;
  logoUrl?: string | null | undefined;
  showName: string;
  /** The licence line and trial count, e.g. "... Licensed Trial · 4 Trials". */
  showSubtitle: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  fee?: HeroFee | null | undefined;
  /** "Tulsa, OK" or the typed address's first line. */
  venue?: string | null | undefined;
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

/** The Heritage hero: a formal invitation in a double-line frame (MYK9-3401). */
export function HeroBlock({
  clubName,
  logoUrl,
  showName,
  showSubtitle,
  trialStartDate,
  trialEndDate,
  entryCloseDate,
  entryWindow,
  fee,
  venue,
  elementsLabel,
  levelsLabel,
  timezone,
  classesHref,
  entryWizardUrl = '',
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
  const days =
    date &&
    (date.cross
      ? `${date.top} to ${date.middle}`
      : `${date.top} ${date.middle.replace(' & ', '–')}`);
  const where = [date?.bottom, venue].filter(Boolean).join(' · ');
  // A passed or cancelled close never reads as still pending (MYK9-3349).
  const closeDay =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.monthDayLong.split(' at ')[0] ??
        formatDateInTimezone(entryCloseDate, timezone, 'long'))
      : null;
  const closes = closeDay
    ? [closeDay, entryWindow?.close?.clockWithZone].filter(Boolean).join(', ')
    : null;
  return (
    <header id="overview" className="hl-hero">
      <div className="hl-frame">
        <div className="hl-frame__inner">
          <HeritageCrest clubName={clubName} logoUrl={logoUrl} size={66} />
          <p className="hl-hero__club">{clubName}</p>
          <HeritageOrnamentRule variant="gold" className="hl-hero__rule" />
          <FittedText
            className="hl-hero__title"
            text={showName || 'Untitled Trial'}
            max={52}
            phoneMax={31}
            maxHeight={130}
          />
          {showSubtitle && <p className="hl-hero__kicker">{showSubtitle}</p>}

          {(days || fee) && (
            <div className="hl-hero__facts">
              {days && (
                <div>
                  <span className="hl-hero__value">{days}</span>
                  {where}
                </div>
              )}
              {fee && (
                <div>
                  <span className="hl-hero__value">{fee.amount}</span>
                  {fee.classesDiffer ? 'some classes differ' : 'per dog, per class'}
                </div>
              )}
            </div>
          )}

          <p className="hl-hero__status">
            {canShowEntryCta ? (
              <>
                <strong>{openStatus}.</strong>
                {closes && ` Closes ${closes}`}
                {fee?.dayOf && ` · ${fee.dayOf} day of the trial`}
              </>
            ) : entryClosed ? (
              <LateEntryContact lead="Entries are closed for this show. " />
            ) : (
              pending.sentence
            )}
          </p>

          <div className="hl-hero__actions">
            {canShowEntryCta && (
              <a ref={enterRef} className="hl-hero__enter" href={entryWizardUrl}>
                {enterLabel}
              </a>
            )}
            <SeeClassesLink
              href={classesHref}
              label="See classes"
              className="hl-hero__see"
              style={{ fontSize: 18, minHeight: 52, opacity: 1, textDecoration: 'none' }}
            />
          </div>

          {elementsLabel && (
            <p className="hl-hero__offered">
              <strong>{elementsLabel}</strong>
              {levelsLabel && ` · ${levelsLabel}`}
            </p>
          )}
          {premium}
        </div>
      </div>
    </header>
  );
}
