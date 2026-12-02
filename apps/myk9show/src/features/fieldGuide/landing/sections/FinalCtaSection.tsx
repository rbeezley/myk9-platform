import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { withEntryTime } from '@/features/_shared/entryWindowMoment';
import type { EntryWindowDisplay } from '@/features/_shared/landing/entryWindowDisplay';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { FieldGuideDarkBand } from '../../components/FieldGuideDarkBand';
import {
  FIELD_GUIDE_BODY_FAMILY,
  FIELD_GUIDE_DISPLAY_FAMILY,
  FIELD_GUIDE_MONO_FAMILY,
} from '../../fonts';
import { fieldGuideColors, fieldGuideSpacing } from '../../tokens';
import { useEntryCloseCountdown } from '@/features/_shared/hooks/useCountdown';
import { formatDateInTimezone } from '../utils/dateFormat';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

interface FinalCtaSectionProps {
  entryWizardUrl: string;
  classesHref: string | null;
  entryCloseDate: string | null;
  entryWindow?: EntryWindowDisplay | undefined;
  timezone: string;
  entryLimit: number | null;
  /** When false, the show has no classes assigned — gate the Enter CTA. */
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

/**
 * §09 Submit your entry — the dark band closer. Heading on the left,
 * a parchment "card" on the right with the entry-wizard URL and the
 * primary orange CTA. Uses the FieldGuideDarkBand primitive but
 * overrides the default mono chrome — the heading inside is sans-700.
 */
export function FinalCtaSection({
  entryWizardUrl,
  classesHref,
  entryCloseDate,
  entryWindow,
  timezone,
  entryLimit,
  canEnterOnline = true,
  entryClosed = false,
}: FinalCtaSectionProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCloseCountdown(entryCloseDate, timezone, entryWindow);
  // Gate on countdown.closed (not just entryCloseDate presence) so a past close
  // date doesn't keep reading as still-pending after registration has closed.
  const closesLabel =
    entryCloseDate && !countdown.closed
      ? withEntryTime(
          formatDateInTimezone(entryCloseDate, timezone, 'long'),
          entryWindow?.closeTimeLabel
        )
      : null;

  return (
    <FieldGuideDarkBand
      as="section"
      paddingY={64}
      paddingX={32}
      style={{ fontFamily: FIELD_GUIDE_BODY_FAMILY }}
    >
      <div
        style={{
          maxWidth: fieldGuideSpacing.contentMax,
          margin: '0 auto',
          display: 'grid',
          gridTemplateColumns: '1fr 320px',
          gap: 56,
          alignItems: 'center',
        }}
      >
        <div>
          <div
            style={{
              fontFamily: FIELD_GUIDE_MONO_FAMILY,
              fontWeight: 600,
              fontSize: 12,
              letterSpacing: '0.04em',
              color: fieldGuideColors.orange,
              marginBottom: 16,
            }}
          >
            §09 · ENTRY{closesLabel ? ` · CLOSES ${closesLabel.toUpperCase()}` : ''}
          </div>
          <h2
            style={{
              margin: '0 0 16px',
              fontFamily: FIELD_GUIDE_DISPLAY_FAMILY,
              fontWeight: 700,
              fontSize: 48,
              letterSpacing: '-0.025em',
              lineHeight: 1.0,
              color: fieldGuideColors.paper,
              maxWidth: '18ch',
            }}
          >
            {canEnterOnline ? (
              <>
                Submit your <span style={{ color: fieldGuideColors.orange }}>entry</span>.
              </>
            ) : entryClosed ? (
              <>
                Entries are <span style={{ color: fieldGuideColors.orange }}>closed</span>.
              </>
            ) : (
              <>
                {pending.headlineLead}{' '}
                <span style={{ color: fieldGuideColors.orange }}>{pending.headlineAccent}</span>.
              </>
            )}
          </h2>
          <p
            style={{
              margin: 0,
              fontFamily: FIELD_GUIDE_BODY_FAMILY,
              fontSize: 15,
              lineHeight: 1.6,
              color: fieldGuideColors.paperTranslucentStrong,
              maxWidth: 540,
            }}
          >
            {!canEnterOnline ? (
              entryClosed ? (
                <LateEntryContact />
              ) : (
                pending.sub
              )
            ) : entryLimit != null ? (
              `${formatEntryLimit(entryLimit)} · first-received basis.`
            ) : (
              // MYK9-2041: no refund promise here. The club's own policy prints in
              // WithdrawalPolicySection, the one place the page states it.
              'First-received basis.'
            )}
          </p>
        </div>
        {canEnterOnline && (
          // MYK9-633 round 2: tightened (was sized around the now-removed
          // button — padding 24 -> 18, the 16px gap under the URL line
          // dropped) so the card doesn't leave ~120px of dead space.
          <div
            style={{
              background: fieldGuideColors.paper,
              color: fieldGuideColors.ink,
              padding: 18,
            }}
          >
            <div
              style={{
                fontFamily: FIELD_GUIDE_MONO_FAMILY,
                fontWeight: 600,
                fontSize: 10.5,
                letterSpacing: '0.04em',
                color: fieldGuideColors.orangeDeep,
                textTransform: 'uppercase',
                marginBottom: 6,
              }}
            >
              ONLINE ENTRY URL
            </div>
            <div
              style={{
                fontFamily: FIELD_GUIDE_DISPLAY_FAMILY,
                fontWeight: 700,
                fontSize: 16,
                letterSpacing: '-0.005em',
                color: fieldGuideColors.ink,
                marginBottom: 10,
                wordBreak: 'break-all',
              }}
            >
              {/* Show origin + path so the URL is correct on every environment
                (staging vercel host, prod, preview deploys). Falls back to
                the relative path during SSR / tests where `window` is undef. */}
              {(typeof window !== 'undefined' ? window.location.host : '') + entryWizardUrl}
            </div>
            {/* MYK9-633: the button here duplicated the top strip's
                "ENTER" CTA — that header CTA is the page's one entry action
                at 640px+; below that it's joined by the mobile-only sticky
                bar at the end of the page. */}
            <div style={{ textAlign: 'center' }}>
              {/* MYK9-633 round 2: this was fieldGuideColors.paper on the
                  card's own paper background — 1.00:1, invisible. The card
                  was always light (paper bg / ink text); orangeDeep is the
                  accent already used for "ONLINE ENTRY URL" above and
                  clears 4.5:1 on paper. */}
              <SeeClassesLink
                href={classesHref}
                style={{
                  color: fieldGuideColors.orangeDeep,
                  fontFamily: FIELD_GUIDE_BODY_FAMILY,
                }}
              />
            </div>
            <div
              style={{
                fontFamily: FIELD_GUIDE_MONO_FAMILY,
                fontWeight: 500,
                fontSize: 10.5,
                letterSpacing: '0.04em',
                color: fieldGuideColors.mute,
                marginTop: 10,
                textAlign: 'center',
              }}
            >
              ~3 MIN · SAVES &amp; RESUMES
            </div>
          </div>
        )}
      </div>
    </FieldGuideDarkBand>
  );
}
