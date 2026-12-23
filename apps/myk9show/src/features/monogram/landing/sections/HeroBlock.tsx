import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { MonogramEmboss } from '../../components/MonogramEmboss';
import { MonogramHeading } from '../../components/MonogramHeading';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import {
  MONOGRAM_BODY_FAMILY,
  MONOGRAM_DISPLAY_FAMILY,
  MONOGRAM_MONOGRAM_FAMILY,
} from '../../fonts';
import { monogramColors, monogramSpacing } from '../../tokens';
import { formatDateInTimezone, formatDateRange } from '../utils/dateFormat';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

interface HeroBlockProps {
  monogramLetters: string;
  showName: string;
  showSubtitle: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  entryLimit: number | null;
  venueName: string | null;
  venueCity: string | null;
  /** Full street address fallback — shown when no structured venue name/city
   * is set, instead of "To be announced" while the address is known and already shown
   * elsewhere on this same page (MonogramFooter). */
  venueAddress?: string | null;
  timezone: string;
  classesHref: string | null;
  canEnterOnline?: boolean;
}

const SMALLCAPS_MUTE: React.CSSProperties = {
  fontFamily: MONOGRAM_BODY_FAMILY,
  fontSize: 11,
  fontWeight: 500,
  letterSpacing: '0.32em',
  textTransform: 'uppercase',
  color: monogramColors.mute,
  display: 'block',
  marginBottom: 6,
};

const META_VALUE: React.CSSProperties = {
  fontFamily: MONOGRAM_DISPLAY_FAMILY,
  fontSize: 22,
  color: monogramColors.ink,
  letterSpacing: '-0.01em',
};

/**
 * Hero block — the visual centerpiece of the Monogram landing.
 *
 * Layout: a 640px embossed-paper monogram floats behind the content (absolute,
 * centered, pointer-events: none). On top, a 4-cell meta grid surfaces the
 * facts a returning entrant scans for: dates, closing, limit, venue.
 *
 * The kicker line uses a flexbox-with-pseudo-elements trick in the mock CSS;
 * here we render explicit decorative rule spans rather than `::before` /
 * `::after`, since inline styles can't address pseudo-elements.
 */
export function HeroBlock({
  monogramLetters,
  showName,
  showSubtitle,
  trialStartDate,
  trialEndDate,
  entryCloseDate,
  entryWindow,
  entryLimit,
  venueName,
  venueCity,
  venueAddress = null,
  timezone,
  classesHref,
  canEnterOnline = true,
}: HeroBlockProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  const entryClosed = countdown.closed;
  const canShowEntryCta = canEnterOnline && !entryClosed;
  const dateRangeLabel = formatDateRange(trialStartDate, trialEndDate, timezone);
  // Gate on countdown.closed (not just entryCloseDate presence) so a past close
  // date doesn't keep reading as still-pending after registration has closed.
  const closesLabel =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.monthDay ?? formatDateInTimezone(entryCloseDate, timezone, 'monthDay'))
      : null;
  const venueLabel = [venueName, venueCity].filter(Boolean).join(' · ') || venueAddress || null;

  // Subtitle: registry license + dateRange, mirroring the handoff's "AKC
  // Licensed Trial · 12–14 June 2026" kicker.
  const heroKicker = [showSubtitle, dateRangeLabel].filter(Boolean).join(' · ');

  return (
    <header
      className="mg-hero"
      style={{
        position: 'relative',
        padding: '96px 56px 80px',
        overflow: 'hidden',
        borderBottom: '1px solid rgba(28, 24, 21, 0.12)',
      }}
    >
      {/* The monogram is a decorative bleed that must sit BEHIND the content,
          not in the flow. Mirrors WelcomeSection/RosterSection/FinalCtaBand:
          an absolute-centered, pointer-events:none layer inside the
          position:relative + overflow:hidden header (positioning lives in
          monogram.css `.mg-hero__monogram`). Without the wrapper the 640px
          glyph rendered in normal flow and pushed the whole hero to ~1554px,
          dropping the CTA far below the fold on short landscape tablets
          (measured at 768px-tall: CTA sat at 1395px). */}
      <div className="mg-hero__monogram" aria-hidden>
        <MonogramEmboss
          letters={monogramLetters}
          size={monogramSpacing.heroMonogramSize}
          variant="embossed"
          surface="paper"
        />
      </div>

      <div
        className="mg-hero__inner"
        style={{
          position: 'relative',
          zIndex: 2,
          maxWidth: 1100,
          margin: '0 auto',
          textAlign: 'center',
        }}
      >
        <div
          className="mg-hero__kicker"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            marginBottom: 36,
          }}
        >
          <span aria-hidden style={{ height: 1, background: monogramColors.ink, width: 60 }} />
          <span
            style={{
              fontFamily: MONOGRAM_BODY_FAMILY,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: '0.32em',
              textTransform: 'uppercase',
              color: monogramColors.bronze,
            }}
          >
            {heroKicker}
          </span>
          <span aria-hidden style={{ height: 1, background: monogramColors.ink, width: 60 }} />
        </div>

        <MonogramHeading level={1} className="mg-hero__title">
          {showName || 'Untitled Trial'}
        </MonogramHeading>

        {showSubtitle && (
          <p
            className="mg-hero__sub"
            style={{
              fontFamily: MONOGRAM_DISPLAY_FAMILY,
              fontStyle: 'italic',
              fontWeight: 400,
              fontSize: 24,
              color: monogramColors.quill,
              maxWidth: 640,
              margin: '24px auto 40px',
            }}
          >
            {showSubtitle}
          </p>
        )}

        <div
          className="mg-hero__meta"
          style={{
            // grid-template-columns lives in monogram.css (.mg-hero__meta) so the
            // <900px / <560px media queries can collapse 4 → 2 → 1 columns; an
            // inline value here would shadow them and overflow at 375px.
            display: 'grid',
            maxWidth: 880,
            margin: '0 auto 44px',
            borderTop: `1px solid ${monogramColors.ink}`,
            borderBottom: `1px solid ${monogramColors.ink}`,
          }}
        >
          <div className="mg-hero__meta-cell" style={metaCellStyle}>
            <span style={SMALLCAPS_MUTE}>Dates</span>
            <span style={META_VALUE}>{dateRangeLabel || '—'}</span>
          </div>
          <div className="mg-hero__meta-cell" style={metaCellStyle}>
            <span style={SMALLCAPS_MUTE}>Closes</span>
            <span style={META_VALUE}>
              {closesLabel ||
                (pending.kind === 'cancelled'
                  ? pending.nav
                  : entryClosed
                    ? 'Closed'
                    : TO_BE_ANNOUNCED_LABEL)}
            </span>
          </div>
          <div className="mg-hero__meta-cell" style={metaCellStyle}>
            <span style={SMALLCAPS_MUTE}>Limit</span>
            <span style={META_VALUE}>{formatEntryLimit(entryLimit)}</span>
          </div>
          <div className="mg-hero__meta-cell" style={metaCellStyleLast}>
            <span style={SMALLCAPS_MUTE}>Venue</span>
            <span style={META_VALUE}>{venueLabel || TO_BE_ANNOUNCED_LABEL}</span>
          </div>
        </div>

        {countdown.hasTarget && !entryClosed && (
          <p
            style={{
              fontFamily: MONOGRAM_BODY_FAMILY,
              fontSize: 13,
              color: monogramColors.mute,
              marginBottom: 28,
              letterSpacing: '0.06em',
            }}
          >
            <span
              style={{
                fontFamily: MONOGRAM_MONOGRAM_FAMILY,
                fontSize: 18,
                color: monogramColors.bronze,
              }}
            >
              {countdown.days}
            </span>{' '}
            days · {String(countdown.hours).padStart(2, '0')}:
            {String(countdown.minutes).padStart(2, '0')} until entries close
          </p>
        )}
        {entryClosed && (
          <p
            style={{
              fontFamily: MONOGRAM_BODY_FAMILY,
              fontSize: 11,
              fontWeight: 500,
              letterSpacing: '0.32em',
              textTransform: 'uppercase',
              color: monogramColors.bronze,
              marginBottom: 28,
            }}
          >
            Entries closed
          </p>
        )}

        {/* MYK9-565: the hero used to repeat the sticky nav's "Enter this
            show" CTA — the middle of the three the reporter counted (top /
            middle / bottom). The nav CTA is the page's one entry action, so
            this section never renders one — but the copy explaining WHY
            entry isn't available yet still belongs here; deleting the CTA
            is not license to delete the guidance the other 7 styles keep. */}
        {!canShowEntryCta && (
          <p
            style={{
              // MYK9-3383: its own line, or the inline "See classes first" link sits against it.
              display: 'block',
              width: 'fit-content',
              maxWidth: 520,
              padding: '16px 28px',
              border: `1px solid ${monogramColors.bronze}`,
              color: monogramColors.quill,
              fontFamily: MONOGRAM_BODY_FAMILY,
              fontSize: 15,
              lineHeight: 1.5,
              margin: '0 auto 20px',
            }}
          >
            {entryClosed ? (
              <>
                <LateEntryContact lead="Entries are closed for this show. " />
              </>
            ) : (
              pending.sentence
            )}
          </p>
        )}

        <SeeClassesLink
          href={classesHref}
          style={{ color: monogramColors.quill, fontFamily: MONOGRAM_BODY_FAMILY }}
        />
      </div>
    </header>
  );
}

const metaCellStyle: React.CSSProperties = {
  padding: '18px 16px',
  borderRight: '1px solid rgba(28, 24, 21, 0.16)',
  textAlign: 'center',
};

const metaCellStyleLast: React.CSSProperties = {
  ...metaCellStyle,
  borderRight: 'none',
};
