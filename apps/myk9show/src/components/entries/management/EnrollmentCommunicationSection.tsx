import { Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  ExhibitorEmailHistory,
  type ExhibitorEmailResend,
} from '@/features/email-delivery-history';
import type { ExhibitorEmailRecipient } from '@/features/lifecycle-emails';
import { formatRelativeTime } from '@/utils/format';

interface EnrollmentCommunicationSectionProps {
  lastDecisionEmailedAt: string | undefined;
  canSendDecisionEmail: boolean;
  onEmail: () => void;
  /** The show the delivery history is read for (MYK9-2403). */
  showId: string | undefined;
  /**
   * The form's dog owners, one per email (MYK9-2506: `groupEntriesByEmailRecipient`). Each
   * owner's history is read for their own address.
   */
  recipients: ExhibitorEmailRecipient[];
  /** The form's registration, for the history's receipt filter (MYK9-2599); independent of `resend`. */
  registrationId?: string | undefined;
  resend?: ExhibitorEmailResend | undefined;
}

export function EnrollmentCommunicationSection({
  lastDecisionEmailedAt,
  canSendDecisionEmail,
  onEmail,
  showId,
  recipients,
  registrationId,
  resend,
}: EnrollmentCommunicationSectionProps) {
  // MYK9-2483: with no address on file a send cannot arrive, so offer none and say why here,
  // the one place this section explains it.
  const emails = recipients.flatMap(recipient => (recipient.email ? [recipient.email] : []));
  const hasEmail = emails.length > 0;
  const noAddress = recipients.flatMap((recipient, index) =>
    recipient.email ? [] : [{ name: recipient.name, index }]
  );
  return (
    <section
      className="mt-3 border-t border-border/60 pt-3"
      aria-labelledby="focused-registration-communication"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3
            id="focused-registration-communication"
            className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground"
          >
            Communication and history
          </h3>
          {lastDecisionEmailedAt && (
            <p className="text-sm text-muted-foreground">
              {`Emailed ${formatRelativeTime(new Date(lastDecisionEmailedAt))}`}
            </p>
          )}
        </div>
        {canSendDecisionEmail && hasEmail && (
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 gap-2"
            onClick={onEmail}
            title="Send an email to the exhibitor"
          >
            <Mail className="h-4 w-4" aria-hidden />
            Email Exhibitor
          </Button>
        )}
      </div>
      {!hasEmail ? (
        <p className="mt-3 text-sm text-muted-foreground">
          This exhibitor has no email address on file, so an email cannot reach them. Let them know
          another way.
        </p>
      ) : (
        <>
          {/* MYK9-2506: one history for the whole form, across its dog owners' addresses. */}
          {showId && (
            <ExhibitorEmailHistory
              showId={showId}
              recipientEmails={emails}
              registrationId={registrationId}
            />
          )}
          {/* MYK9-2599: one resend for the form, in every state of the history, never per row. */}
          {resend && (
            <button
              type="button"
              className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"
              disabled={resend.disabled}
              onClick={() => resend.onResend(resend.registrationId)}
            >
              Resend confirmation
            </button>
          )}
          {noAddress.map(({ name, index }) => (
            <p key={`no-address-${index}`} className="mt-3 text-sm text-muted-foreground">
              {name ?? 'One owner'} has no email address on file, so an email cannot reach them. Let
              them know another way.
            </p>
          ))}
        </>
      )}
    </section>
  );
}
