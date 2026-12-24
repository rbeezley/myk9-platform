import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { posterSpacing } from '../../tokens';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { formatDateInTimezone } from '../utils/dateFormat';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import {
  pagePalette as posterColors,
  POSTER_DISPLAY_FAMILY,
  POSTER_DISPLAY_TIGHT_FAMILY,
  POSTER_MONO_FAMILY,
} from '../pageTheme';

interface FinalCtaSectionProps {
  classesHref: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  timezone: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

/**
 * The Poster closing block: the closing date as a kicker, the headline and why
 * entry is or is not available. The entry button lives in the hero and the strip.
 */
export function FinalCtaSection({
  classesHref,
  entryCloseDate,
  entryWindow,
  timezone,
  canEnterOnline = true,
  entryClosed = false,
}: FinalCtaSectionProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  // Gate on countdown.closed (not just entryCloseDate presence) so a past close
  // date doesn't keep reading as still-pending after registration has closed.
  const closesLabel =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.day.toUpperCase() ??
        formatDateInTimezone(entryCloseDate, timezone, 'monthDayUpper'))
      : null;
  const closesTime =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.clockWithZone ??
        formatDateInTimezone(entryCloseDate, timezone, 'time'))
      : null;

  return (
    <section
      data-poster-final-cta
      style={{
        background: posterColors.cream,
        position: 'relative',
        overflow: 'hidden',
        borderTop: `2px solid ${posterColors.ink}`,
      }}
    >
      <div
        style={{
          maxWidth: posterSpacing.contentMax,
          margin: '0 auto',
          padding: `120px ${posterSpacing.pageGutterX}px`,
          position: 'relative',
          zIndex: 2,
        }}
      >
        <div
          style={{
            fontFamily: POSTER_MONO_FAMILY,
            fontWeight: 600,
            fontSize: 12,
            letterSpacing: '0.04em',
            color: posterColors.red,
            marginBottom: 24,
          }}
        >
          № 09 / ENTER
          {closesLabel
            ? ` · CLOSES ${closesLabel}${closesTime ? ` · ${closesTime.toUpperCase()}` : ''}`
            : ''}
        </div>
        <h2
          style={{
            fontFamily: POSTER_DISPLAY_FAMILY,
            fontWeight: 400,
            // poster.css shrinks it under 960px (MYK9-2744).
            fontSize: 'var(--po-final-cta-size, 96px)',
            lineHeight: 1.05,
            color: posterColors.ink,
            margin: '0 0 24px',
            maxWidth: '14ch',
          }}
        >
          {canEnterOnline ? (
            <>
              Enter
              <br />
              your <span style={{ color: posterColors.red }}>dog.</span>
              <br />
              Today.
            </>
          ) : entryClosed ? (
            <>
              Entries are <span style={{ color: posterColors.red }}>closed.</span>
            </>
          ) : (
            <>
              {pending.headlineLead}{' '}
              <span style={{ color: posterColors.red }}>{pending.headlineAccent}</span>.
            </>
          )}
        </h2>
        {canEnterOnline ? (
          <>
            <p
              style={{
                fontFamily: POSTER_DISPLAY_TIGHT_FAMILY,
                fontWeight: 800,
                fontSize: 22,
                letterSpacing: '-0.015em',
                lineHeight: 1.35,
                color: posterColors.inkSoft,
                maxWidth: 540,
                margin: '0 0 40px',
              }}
            >
              First-received basis.
            </p>
            {/* MYK9-633: the button here duplicated the top strip's
                "ENTER" CTA — that header CTA is the page's one entry action
                at 640px+; below that it's joined by the mobile-only sticky
                bar at the end of the page. */}
          </>
        ) : (
          <p
            style={{
              fontFamily: POSTER_DISPLAY_TIGHT_FAMILY,
              fontWeight: 800,
              fontSize: 22,
              letterSpacing: '-0.015em',
              lineHeight: 1.35,
              color: posterColors.inkSoft,
              maxWidth: 540,
              margin: 0,
            }}
          >
            {entryClosed ? <LateEntryContact /> : pending.sub}
          </p>
        )}
        <div style={{ marginTop: 14, position: 'relative', zIndex: 3 }}>
          <SeeClassesLink
            href={entryClosed || pending.kind === 'cancelled' ? null : classesHref}
            style={{ color: posterColors.ink, fontFamily: POSTER_MONO_FAMILY }}
          />
        </div>
      </div>
    </section>
  );
}
