import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { SeeClassesLink } from '@/features/_shared/SeeClassesLink';
import { useEntryCountdown } from '@/features/_shared/hooks/useEntryCountdown';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import { LateEntryContact } from '@/features/_shared/landing/LateEntryContact';
import { formatDateInTimezone } from '../utils/dateFormat';

interface FinalCtaSectionProps {
  classesHref: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  timezone: string;
  entryLimit: number | null;
  /** When false, entry is not available: closed, cancelled or still pending. */
  canEnterOnline?: boolean;
  entryClosed?: boolean;
}

/**
 * The closing word on entering. It carries no Enter button of its own (MYK9-633): the hero's,
 * and below 640px the sticky bar, are the page's one entry action.
 */
export function FinalCtaSection({
  classesHref,
  entryCloseDate,
  entryWindow,
  timezone,
  entryLimit,
  canEnterOnline = true,
  entryClosed = false,
}: FinalCtaSectionProps) {
  const pending = usePendingEntryCopy();
  const countdown = useEntryCountdown(entryCloseDate, timezone, entryWindow);
  // Gate on countdown.closed, not just a close date: a past date must not read as still pending.
  const closes =
    entryCloseDate && countdown.closeAhead
      ? (entryWindow?.close?.long ?? formatDateInTimezone(entryCloseDate, timezone, 'long'))
      : null;

  return (
    <section className="fgl-section fgl-column" aria-labelledby="final-entry-heading">
      <h2 id="final-entry-heading">
        {canEnterOnline
          ? 'Ready to enter?'
          : entryClosed
            ? 'Entries are closed.'
            : `${pending.headlineLead} ${pending.headlineAccent}.`}
      </h2>
      {closes && <p>Entries close {closes}.</p>}
      <p>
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
      <SeeClassesLink href={entryClosed || pending.kind === 'cancelled' ? null : classesHref} />
    </section>
  );
}
