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
  resend?: ExhibitorEmailResend | undefined;
}

export function EnrollmentCommunicationSection({
  lastDecisionEmailedAt,
  canSendDecisionEmail,
  onEmail,
  showId,
  recipients,
  resend,
}: EnrollmentCommunicationSectionProps) {
  // MYK9-2483: with no address on file a send cannot arrive, so offer none and say why here,
  // the one place this section explains it.
  const hasEmail = recipients.some(recipient => recipient.email);
  const severalOwners = recipients.length > 1;
  return (
    <section
      className="border-t border-border/60 px-4 py-3"
      aria-labelledby="focused-registration-communication"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 id="focused-registration-communication" className="font-semibold">
            Communication and history
          </h3>
          {lastDecisionEmailedAt && (
            <p className="text-sm text-muted-foreground">
              {`Decision emailed ${formatRelativeTime(new Date(lastDecisionEmailedAt))}`}
            </p>
          )}
        </div>
        {canSendDecisionEmail && hasEmail && (
          <Button
            size="sm"
            variant="outline"
            className="min-h-11 gap-2"
            onClick={onEmail}
            title="Send decision email to exhibitor"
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
        recipients.map((recipient, index) =>
          // MYK9-2506: a form with dogs of two owners shows each owner's emails under their name.
          recipient.email ? (
            <div key={recipient.email}>
              {severalOwners && (
                <h4 className="mt-3 text-sm font-medium">{recipient.name ?? recipient.email}</h4>
              )}
              {showId && (
                <ExhibitorEmailHistory
                  showId={showId}
                  recipientEmail={recipient.email}
                  resend={resend}
                />
              )}
            </div>
          ) : (
            <p key={`no-address-${index}`} className="mt-3 text-sm text-muted-foreground">
              {recipient.name ?? 'One owner'} has no email address on file, so an email cannot reach
              them. Let them know another way.
            </p>
          )
        )
      )}
    </section>
  );
}
