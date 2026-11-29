import { toast } from 'sonner';
import { groupEntriesByEmailRecipient } from '@/features/lifecycle-emails/exhibitorEmailRecipient';
import { logger } from '@/services/LoggingService';
import { supabase } from '@/services/database/supabaseClient';
import { resolveSecretaryCc } from '@/services/notifications/ccSecretary';
import { EntryStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';

const SEND_FAILED = 'Entry decision is saved. The email did not send yet.';

/** The server refused because this page is out of date (MYK9-2506): it says what to do. */
async function isStaleRequest(err: unknown): Promise<boolean> {
  const context =
    err && typeof err === 'object' && 'context' in err
      ? (err as { context?: unknown }).context
      : undefined;
  if (!(context instanceof Response)) return false;
  try {
    const body: unknown = await context.clone().json();
    return (
      !!body && typeof body === 'object' && (body as { code?: unknown }).code === 'stale_request'
    );
  } catch {
    return false;
  }
}

type Decision =
  | 'accepted'
  | 'not_accepted'
  | 'waitlisted'
  | 'withdrawn'
  | 'scratched'
  | 'missing_info'
  | 'pending';

function statusToDecision(s: EntryStatus): Decision {
  if (s === EntryStatus.ACCEPTED) return 'accepted';
  if (s === EntryStatus.REJECTED) return 'not_accepted';
  if (s === EntryStatus.CANCELLED) return 'withdrawn';
  if (s === EntryStatus.SCRATCHED) return 'scratched';
  if (s === EntryStatus.WAITLIST) return 'waitlisted';
  if (s === EntryStatus.MISSING_INFO) return 'missing_info';
  return 'pending';
}

async function secretaryCc(showId: string): Promise<string[] | undefined> {
  if (!showId) return undefined;
  // EntryManagementShow is a slim type without secretary fields; fetch them separately.
  const { data: showRow } = await supabase
    .from('shows')
    .select('secretary_email, cc_secretary_on_exhibitor_emails')
    .eq('id', showId)
    .maybeSingle();
  const resolved = resolveSecretaryCc(
    showRow?.cc_secretary_on_exhibitor_emails,
    showRow?.secretary_email
  );
  return resolved.length > 0 ? resolved : undefined;
}

/**
 * Email Exhibitor for one entry form (MYK9-2506): ONE email per dog owner, each listing only
 * that owner's dogs, greeting that owner and sent to that owner's address. The server checks
 * the entries it is given all belong to one owner and addresses that owner itself.
 *
 * `amountDue` is the whole form's balance. It goes only in a single-owner form's email: split
 * across owners it would tell each one the other's money, and a per-owner due built from entry
 * fees is never emailed (MYK9-1968).
 */
export async function sendDecisionEmailsByOwner(args: {
  registrationId: string;
  registrationEntries: EntryManagementEntry[];
  showId: string;
  show: { name?: string | null; start_date?: string | null } | null;
  message?: string | undefined;
  amountDue?: number | undefined;
}): Promise<void> {
  const owners = groupEntriesByEmailRecipient(args.registrationEntries);
  const reachable = owners.filter(owner => owner.email);
  if (reachable.length === 0) {
    toast.error('No email address on file for this exhibitor.');
    return;
  }
  for (const owner of owners) {
    if (!owner.email) {
      toast.info(
        `${owner.name || 'One owner'} has no email address on file, so no email was sent to them.`
      );
    }
  }
  const amountDue = owners.length === 1 ? args.amountDue : undefined;

  let cc: string[] | undefined;
  try {
    cc = await secretaryCc(args.showId);
  } catch (err) {
    logger.warn('Failed to send decision email', 'pages', {}, err as Error);
    toast.error(SEND_FAILED);
    return;
  }

  for (const owner of reachable) {
    try {
      const { error } = await supabase.functions.invoke('send-email', {
        body: {
          type: 'entry_decision',
          to: owner.email,
          exhibitorName: owner.name ?? '',
          showName: args.show?.name ?? 'the show',
          showDate: args.show?.start_date ?? '',
          registrationId: args.registrationId,
          ...(args.message ? { message: args.message } : {}),
          ...(amountDue !== undefined ? { amountDue } : {}),
          ...(cc ? { cc } : {}),
          entries: owner.entries.map(e => ({
            entryId: e.id,
            dogName: e.dogName,
            className: e.classes?.[0]?.name ?? 'Unknown Class',
            status: statusToDecision(e.entryStatus),
            armbandNumber: e.armbandNumber,
          })),
        },
      });
      if (error) throw error;
      toast.success(`Decision email sent to ${owner.email}`);
    } catch (err) {
      logger.warn('Failed to send decision email', 'pages', {}, err as Error);
      toast.error(
        (await isStaleRequest(err))
          ? `Entry decision is saved, but no email went to ${owner.email}: this page is out of date. Restart the app and send the email again.`
          : SEND_FAILED
      );
    }
  }
}
