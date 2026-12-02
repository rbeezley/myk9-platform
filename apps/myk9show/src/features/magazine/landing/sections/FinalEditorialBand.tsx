import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { withEntryTime } from '@/features/_shared/entryWindowMoment';
import type { EntryWindowDisplay } from '@/features/_shared/landing/entryWindowDisplay';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { useEntryCloseCountdown } from '@/features/_shared/hooks/useCountdown';
import { formatDateInTimezone } from '../utils/dateFormat';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';

interface FinalEditorialBandProps {
  classesHref: string | null;
  entryCloseDate: string | null;
  entryWindow?: EntryWindowDisplay | undefined;
  timezone: string;
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

/**
 * Final CTA — the dark editorial band that closes the page.
 *
 * Renders the `--mz-final-band` gradient (`gold-3 → 2e2820 → 1a1a1a`) full-
 * bleed, with a gold smallcaps eyebrow giving the "closes" timestamp, a 96px
 * Cormorant italic title, a short dek, and a paper-on-ink button with the
 * editorial italic CTA voice ("Open the entry wizard").
 *
 * The italic emphasis word inside the title ("cordially invited") uses the
 * inline `em.em-gold` pattern — but here the gradient text-clip would
 * disappear against the dark band, so we explicitly override the color to
 * `--mz-gold-1` for legibility. This is the one place the gold accent is *not*
 * the dark gold-3.
 */
export function FinalEditorialBand({
  classesHref,
  entryCloseDate,
  entryWindow,
  timezone,
  canEnterOnline = true,
  entryClosed = false,
}: FinalEditorialBandProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCloseCountdown(entryCloseDate, timezone, entryWindow);
  // Gate on countdown.closed (not just entryCloseDate presence) so a past close
  // date doesn't keep reading as still-pending after registration has closed.
  const closesLine =
    entryCloseDate && !countdown.closed
      ? `Closing ${withEntryTime(formatDateInTimezone(entryCloseDate, timezone, 'long'), entryWindow?.closeTimeLabel)}`
      : null;

  return (
    <section
      className="px-6 py-24 text-center md:px-16 md:py-32"
      style={{
        background: 'var(--mz-final-band)',
        color: 'var(--mz-paper)',
      }}
    >
      <div className="mx-auto flex max-w-[1080px] flex-col items-center gap-6">
        {closesLine && (
          <div
            className="text-xs uppercase"
            style={{
              color: 'var(--mz-gold-1)',
              fontFamily: 'var(--mz-meta)',
              letterSpacing: '0.32em',
            }}
          >
            {closesLine}
          </div>
        )}

        <h2
          className="max-w-[18ch]"
          style={{
            fontFamily: 'var(--mz-display)',
            fontWeight: 500,
            fontSize: 'clamp(48px, 8vw, 96px)',
            letterSpacing: '-0.015em',
            lineHeight: 0.95,
            color: 'var(--mz-paper)',
            textWrap: 'balance',
          }}
        >
          {canEnterOnline ? (
            <>
              You are{' '}
              <em style={{ fontStyle: 'italic', color: 'var(--mz-gold-1)' }}>cordially invited</em>{' '}
              to enter.
            </>
          ) : entryClosed ? (
            <>
              Entries are <em style={{ fontStyle: 'italic', color: 'var(--mz-gold-1)' }}>closed</em>
              .
            </>
          ) : (
            <>
              {pending.headlineLead}{' '}
              <em style={{ fontStyle: 'italic', color: 'var(--mz-gold-1)' }}>
                {pending.headlineAccent}
              </em>
              .
            </>
          )}
        </h2>

        {canEnterOnline ? (
          <>
            <p
              className="max-w-xl italic"
              style={{
                color: 'var(--mz-paper-mute)',
                fontFamily: 'var(--mz-display)',
                fontSize: 'clamp(17px, 2vw, 22px)',
                lineHeight: 1.5,
              }}
            >
              First-received basis.
            </p>

            {/* MYK9-633: the button here duplicated the header nav's
                "Enter the trial" CTA — that header CTA is the page's one
                entry action at 640px+; below that it's joined by the
                mobile-only sticky bar at the end of the page. */}
          </>
        ) : (
          <p
            className="max-w-xl italic"
            style={{
              color: 'var(--mz-paper-mute)',
              fontFamily: 'var(--mz-display)',
              fontSize: 'clamp(17px, 2vw, 22px)',
              lineHeight: 1.5,
            }}
          >
            {entryClosed ? <LateEntryContact /> : pending.sub}
          </p>
        )}

        <SeeClassesLink
          href={classesHref}
          className="mt-3 block"
          style={{ color: 'var(--mz-paper)' }}
        />
      </div>
    </section>
  );
}
