import { SHOW_FULL_COPY } from './pendingEntryCopy';
import { WAITLIST_SENTENCE, WAITLIST_STATUS_LABEL } from './showWaitlistContext';

/**
 * MYK9-3368: says at the top of every style that the show is full but still takes waitlist
 * requests. Several styles print no "entries open" line that could carry it.
 */
export function FullShowNotice() {
  return (
    <div
      className="border-b border-border bg-muted px-4 py-3 text-center text-sm text-foreground sm:px-6"
      role="note"
      aria-label={WAITLIST_STATUS_LABEL}
    >
      <strong>{SHOW_FULL_COPY.sentence}</strong> {WAITLIST_SENTENCE}
    </div>
  );
}
