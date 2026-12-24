import { useRef, useState } from 'react';
import { toast } from 'sonner';
import {
  RECENTLY_SENT_MESSAGE,
  sendRegistrationConfirmationEmail,
} from '@/components/shows/RegistrationWorkflow/sendRegistrationConfirmationEmail';
import { BulkItemSkippedError, dispatchBulk } from '@/hooks/bulkDispatch';
import { ENTRY_ACTION_COPY } from '@/hooks/entryManagementErrorCopy';
import type { EntryManagementEntry } from '@/types/entry-management-types';

/** Low on purpose: the mail provider limits how many sends it takes per second. */
export const BULK_RESEND_CONCURRENCY = 2;
const COOLDOWN_MS = 60_000;
const RECENT_REASON = 'sent less than a minute ago';

/** Resending a form's confirmation email, one at a time or for a selection (MYK9-3458). */
export function useResendConfirmationEmails(entries: readonly EntryManagementEntry[]) {
  const [cooldowns, setCooldowns] = useState<Record<string, number>>({});
  // One batch at a time, so the concurrency limit holds across selections.
  const bulkRunning = useRef(false);
  const isResendDisabled = (registrationId: string) =>
    (cooldowns[registrationId] ?? 0) > Date.now();

  const hold = (ids: readonly string[], until: number) =>
    setCooldowns(current => ({ ...current, ...Object.fromEntries(ids.map(id => [id, until])) }));

  /** Sends one form's email. A failure lifts the cooldown, so it can be tried again. */
  const send = async (registrationId: string) => {
    hold([registrationId], Date.now() + COOLDOWN_MS);
    try {
      const result = await sendRegistrationConfirmationEmail(registrationId);
      if (result.recentlySent) throw new BulkItemSkippedError(RECENT_REASON);
      if (!result.ok) throw new Error(result.error);
    } catch (error) {
      // A recent send keeps the cooldown; anything else can be tried again at once.
      if (!(error instanceof BulkItemSkippedError)) hold([registrationId], 0);
      throw error;
    }
  };

  const handleResendEmail = async (registrationId: string) => {
    try {
      await send(registrationId);
      toast.success('Confirmation email resent');
    } catch (error) {
      if (error instanceof BulkItemSkippedError) toast.info(RECENTLY_SENT_MESSAGE);
      else toast.error(ENTRY_ACTION_COPY.resendEmailFailed);
    }
  };

  const formName = (registrationId: string) => {
    const entry = entries.find(item => item.registrationId === registrationId);
    const name = entry?.ownerName || entry?.handlerName || 'Unnamed exhibitor';
    return entry?.confirmationNumber ? `${name} (${entry.confirmationNumber})` : name;
  };

  /** `onStarted` runs only when the batch is accepted, so a refused one keeps its selection. */
  const resendBulk = async (registrationIds: readonly string[], onStarted?: () => void) => {
    const total = registrationIds.length;
    if (total === 0) return;
    if (bulkRunning.current) {
      toast.info('Still sending the last batch. Try again when it finishes.');
      return;
    }
    bulkRunning.current = true;
    onStarted?.();
    const forms = total === 1 ? '1 confirmation email' : `${total} confirmation emails`;
    // Held until each one is sent, so a form still waiting its turn cannot be sent twice.
    hold(registrationIds, Number.POSITIVE_INFINITY);
    const toastId = toast.loading(`Resending ${forms}…`);
    try {
      const { succeeded, failed, declined } = await dispatchBulk(
        registrationIds,
        send,
        BULK_RESEND_CONCURRENCY
      );
      const skipped = declined?.length ? ` ${declined.length} skipped, ${RECENT_REASON}.` : '';
      if (failed.length > 0) {
        toast.error(`Resent ${succeeded.length} of ${forms}. ${failed.length} failed.${skipped}`, {
          id: toastId,
          description: `Not sent: ${failed.map(({ item }) => formName(item)).join(', ')}`,
        });
      } else if (skipped) {
        toast.info(`Resent ${succeeded.length} of ${forms}.${skipped}`, { id: toastId });
      } else {
        toast.success(`Resent ${forms}`, { id: toastId });
      }
    } finally {
      bulkRunning.current = false;
    }
  };

  return { isResendDisabled, handleResendEmail, resendBulk };
}
