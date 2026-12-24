import { useState } from 'react';
import { toast } from 'sonner';
import { sendRegistrationConfirmationEmail } from '@/components/shows/RegistrationWorkflow/sendRegistrationConfirmationEmail';
import { dispatchBulk } from '@/hooks/bulkDispatch';
import { ENTRY_ACTION_COPY } from '@/hooks/entryManagementErrorCopy';
import type { EntryManagementEntry } from '@/types/entry-management-types';

/** Low on purpose: the mail provider limits how many sends it takes per second. */
export const BULK_RESEND_CONCURRENCY = 2;
const COOLDOWN_MS = 60_000;

/** Resending a form's confirmation email, one at a time or for a selection (MYK9-3458). */
export function useResendConfirmationEmails(entries: readonly EntryManagementEntry[]) {
  const [cooldowns, setCooldowns] = useState<Record<string, number>>({});
  const isResendDisabled = (registrationId: string) =>
    (cooldowns[registrationId] ?? 0) > Date.now();

  const hold = (ids: readonly string[], until: number) =>
    setCooldowns(current => ({ ...current, ...Object.fromEntries(ids.map(id => [id, until])) }));

  /** Sends one form's email. A failure lifts the cooldown, so it can be tried again. */
  const send = async (registrationId: string) => {
    hold([registrationId], Date.now() + COOLDOWN_MS);
    try {
      const result = await sendRegistrationConfirmationEmail(registrationId);
      if (!result.ok) throw new Error(result.error);
    } catch (error) {
      hold([registrationId], 0);
      throw error;
    }
  };

  const handleResendEmail = async (registrationId: string) => {
    try {
      await send(registrationId);
      toast.success('Confirmation email resent');
    } catch {
      toast.error(ENTRY_ACTION_COPY.resendEmailFailed);
    }
  };

  const exhibitorName = (registrationId: string) => {
    const entry = entries.find(item => item.registrationId === registrationId);
    return entry?.ownerName || entry?.handlerName || 'Unnamed exhibitor';
  };

  const resendBulk = async (registrationIds: readonly string[]) => {
    const total = registrationIds.length;
    if (total === 0) return;
    const forms = total === 1 ? '1 confirmation email' : `${total} confirmation emails`;
    // Held until each one is sent, so a form still waiting its turn cannot be sent twice.
    hold(registrationIds, Number.POSITIVE_INFINITY);
    const toastId = toast.loading(`Resending ${forms}…`);
    const { succeeded, failed } = await dispatchBulk(
      registrationIds,
      send,
      BULK_RESEND_CONCURRENCY
    );
    if (failed.length === 0) {
      toast.success(`Resent ${forms}`, { id: toastId });
      return;
    }
    toast.error(`Resent ${succeeded.length} of ${forms}. ${failed.length} failed.`, {
      id: toastId,
      description: `Not sent: ${failed.map(({ item }) => exhibitorName(item)).join(', ')}`,
    });
  };

  return { isResendDisabled, handleResendEmail, resendBulk };
}
