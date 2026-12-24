import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { BannerFlagBar } from '../../components/BannerFlagBar';
import { BANNER_BODY_FAMILY, BANNER_DISPLAY_FAMILY } from '../../fonts';
import { bannerSpacing } from '../../tokens';
import { formatDateInTimezone, formatDateRange } from '../utils/dateFormat';
import type { BannerBrandColors } from '../../hooks/useBannerBrandColor';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

interface FlagMastheadProps {
  brandColors: BannerBrandColors;
  showName: string;
  showSubtitle: string;
  clubName: string;
  trialStartDate: string | null;
  trialEndDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  entryLimit: number | null;
  venueName: string | null;
  venueCity: string | null;
  venueAddress?: string | null;
  timezone: string;
  classesHref: string | null;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

/**
 * The masthead — the signature Banner element. Full-bleed flag-color bar
 * holding the show identity: kicker, huge title, sub-paragraph, 4-cell
 * meta grid, primary CTA. Left-aligned throughout.
 */
export function FlagMasthead({
  brandColors,
  showName,
  showSubtitle,
  clubName,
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
  entryClosed = false,
}: FlagMastheadProps) {
  const pending = usePendingEntryCopy();
  const dateRangeLabel = formatDateRange(trialStartDate, trialEndDate, timezone);
  const closesLabel = entryCloseDate
    ? (entryWindow?.close?.monthDay ?? formatDateInTimezone(entryCloseDate, timezone, 'monthDay'))
    : null;
  const venueLabel = [venueName, venueCity].filter(Boolean).join(', ') || venueAddress || null;

  return (
    <BannerFlagBar variant="masthead" color={brandColors.flag} textColor={brandColors.textOnFlag}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 40,
        }}
      >
        <span
          style={{
            fontFamily: BANNER_DISPLAY_FAMILY,
            fontWeight: 700,
            fontSize: 14,
            letterSpacing: '-0.02em',
          }}
        >
          {clubName}
        </span>
        {/* MYK9-633 round 2: the CTA here lived in the non-sticky masthead,
            so a visitor scrolled past it (or the sticky sub-bar below) had
            no reachable entry action at any scroll position. Moved to
            StickyNav, which persists — the fallback prose stays here since
            it's guidance, not an action. */}
        {!canEnterOnline && (
          <p
            style={{
              maxWidth: 320,
              margin: 0,
              padding: '10px 22px',
              border: `1.5px solid ${brandColors.textOnFlag}`,
              fontFamily: BANNER_BODY_FAMILY,
              fontWeight: 500,
              fontSize: 12,
              lineHeight: 1.5,
              color: brandColors.textOnFlag,
              opacity: 0.85,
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
          href={entryClosed || pending.kind === 'cancelled' ? null : classesHref}
          style={{ color: brandColors.textOnFlag, fontFamily: BANNER_BODY_FAMILY }}
        />
      </div>

      <p
        style={{
          fontFamily: BANNER_BODY_FAMILY,
          fontWeight: 500,
          fontSize: 11,
          letterSpacing: '0.32em',
          textTransform: 'uppercase',
          opacity: 0.75,
          margin: '0 0 18px',
        }}
      >
        {showSubtitle}
      </p>

      <h1
        className="bn-hero-title"
        style={{
          fontFamily: BANNER_DISPLAY_FAMILY,
          fontWeight: 900,
          fontSize: 88,
          letterSpacing: '-0.045em',
          lineHeight: 0.95,
          margin: 0,
          maxWidth: 900,
        }}
      >
        {showName || 'Untitled Trial'}
      </h1>

      <div
        className="bn-meta-grid"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          ['--bn-meta-rule' as string]: brandColors.textOnFlag,
          gap: 0,
          marginTop: 40,
          maxWidth: bannerSpacing.contentMax,
          borderTop: `1px solid ${brandColors.textOnFlag}`,
          borderBottom: `1px solid ${brandColors.textOnFlag}`,
        }}
      >
        {[
          { label: 'Dates', value: dateRangeLabel || '—' },
          {
            label: 'Closes',
            value:
              pending.kind === 'cancelled' ? pending.nav : closesLabel || TO_BE_ANNOUNCED_LABEL,
          },
          { label: 'Capacity', value: formatEntryLimit(entryLimit) },
          { label: 'Venue', value: venueLabel || TO_BE_ANNOUNCED_LABEL },
        ].map((cell, i, arr) => (
          <div
            key={cell.label}
            className="bn-meta-cell"
            style={{
              padding: '20px 14px',
              borderRight: i === arr.length - 1 ? 'none' : `1px solid ${brandColors.textOnFlag}`,
            }}
          >
            <div
              style={{
                fontFamily: BANNER_BODY_FAMILY,
                fontWeight: 500,
                fontSize: 10,
                letterSpacing: '0.28em',
                textTransform: 'uppercase',
                opacity: 0.75,
                marginBottom: 6,
              }}
            >
              {cell.label}
            </div>
            <div
              style={{
                fontFamily: BANNER_DISPLAY_FAMILY,
                fontWeight: 800,
                fontSize: 22,
                letterSpacing: '-0.025em',
                color: brandColors.textOnFlag,
                overflowWrap: 'anywhere',
              }}
            >
              {cell.value}
            </div>
          </div>
        ))}
      </div>
    </BannerFlagBar>
  );
}
