// Sends the exhibitor's entry confirmation email for a paid order
// (MYK9-2423 split from index.ts).
import Stripe from 'npm:stripe@17.7.0';
import { logReceiptEmail, type ReceiptContent } from './receiptEmailLog.ts';
import { buildReceiptStampPayload } from '../_shared/entryReceiptStamp.ts';
import { sendResendEmailWithRetry } from '../_shared/resendEmail.ts';
import { secretaryReplyTo } from '../_shared/secretaryReplyTo.ts';
import {
  resolveSecretaryEmail,
  type SecretaryLookupClient,
} from '../_shared/resolveSecretaryEmail.ts';
import {
  receiptEntryFeeCents,
  renderStripeEntryConfirmationEmail,
} from './entryConfirmationEmail.ts';
import { isLoadTestReceipt } from './loadTestReceipt.ts';
import {
  formatVenueLines,
  JUDGE_ASSIGNMENT_NAME_SELECT,
  judgeNamesByClass,
  myShowsUrl,
  type JudgeAssignmentNameRow,
} from '../_shared/exhibitorEmailDetails.ts';
import { resendApiKey, FROM_EMAIL, supabase } from './webhookContext.ts';

/**
 * Each class's confirmed judge (MYK9-1999). A failed read names no judge ("Judge to be
 * announced") rather than holding the receipt: the receipt is about the money.
 */
async function loadClassJudgeNames(classIds: string[]): Promise<Map<string, string>> {
  if (classIds.length === 0) return new Map();
  const { data, error } = await supabase
    .from('judge_assignments')
    .select(JUDGE_ASSIGNMENT_NAME_SELECT)
    .in('class_id', [...new Set(classIds)])
    .eq('status', 'confirmed');
  if (error) {
    console.error('Could not read class judges for the receipt:', error.message);
    return new Map();
  }
  return judgeNamesByClass((data ?? []) as unknown as JudgeAssignmentNameRow[]);
}

/**
 * Send entry confirmation email via send-email function
 */
export async function sendEntryConfirmationEmail(
  cart: { show_id: string; exhibitor: { person_id: string } },
  entryIds: string[],
  session: Stripe.Checkout.Session,
  authoritative: {
    subtotalCents: number | null;
    serviceFeeCents: number | null;
    totalCents: number;
    refundPendingCents: number;
    confirmationNumber: string | null;
    /** A payment-link receipt (MYK9-2681): an entry with no recorded fee shows no price. */
    omitUnverifiedEntryFees?: boolean;
  }
): Promise<boolean> {
  let deliveryAttemptRecorded = false;
  // True once the provider accepted the message (MYK9-964 receipt marker).
  let providerAccepted = false;
  let recipientEmail: string | null = null;
  // The rendered receipt, kept beside the email_log row once built (MYK9-2408).
  let renderedReceipt: ReceiptContent | null = null;
  const recordDeliveryAttempt = async (args: {
    status: 'sent' | 'failed';
    messageId?: string | null;
    errorMessage?: string | null;
  }) => {
    await logReceiptEmail(
      supabase as unknown as Parameters<typeof logReceiptEmail>[0],
      {
        recipient_email: recipientEmail,
        email_type: 'registration_confirmation',
        resend_message_id: args.messageId ?? null,
        status: args.status,
        status_updated_at: new Date().toISOString(),
        error_message: args.errorMessage ?? null,
        show_id: cart.show_id,
      },
      renderedReceipt
    );
    deliveryAttemptRecorded = true;
  };

  try {
    // Get exhibitor email and name
    const { data: person } = await supabase
      .from('people')
      .select('email, first_name, last_name')
      .eq('id', cart.exhibitor.person_id)
      .single();

    if (!person?.email) {
      console.error('No email found for exhibitor');
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'recipient_unresolved' });
      return false;
    }
    recipientEmail = person.email;
    // MYK9-3377: reported as sent, so the webhook neither retries nor records a failure.
    if (isLoadTestReceipt(session, person.email)) return true;

    // Get show details. `location` is where the show wizard saves the street address (MYK9-2486).
    const { data: show } = await supabase
      .from('shows')
      .select(
        'name, start_date, end_date, location, venue_name, address, city, state, zip_code, secretary_email'
      )
      .eq('id', cart.show_id)
      .single();

    if (!show) {
      console.error('Show not found');
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'show_unresolved' });
      return false;
    }

    // Get entry details with dog and class info. entries has entry_fee in
    // DOLLARS — there is no entry_fee_cents column; selecting it errors the
    // whole query and silently skipped every confirmation email (Codex P1).
    const { data: entries, error: entriesError } = await supabase
      .from('entries')
      .select(
        `
        id,
        entry_fee,
        class_id,
        dogs:dog_id (name, call_name),
        classes:class_id (name, level)
      `
      )
      .in('id', entryIds);

    if (entriesError) {
      console.error('Entries fetch for confirmation email failed:', entriesError);
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'entries_unresolved' });
      return false;
    }

    if (!entries || entries.length === 0) {
      console.error('No entries found for confirmation email');
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'entries_unresolved' });
      return false;
    }

    // Format show date
    const startDate = new Date(show.start_date);
    const endDate = show.end_date ? new Date(show.end_date) : null;
    let showDate = startDate.toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
    if (endDate && endDate.getTime() !== startDate.getTime()) {
      showDate += ` - ${endDate.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      })}`;
    }

    // MYK9-1999: the venue and its street address, and each class's judge, both known at entry.
    const showLocation = formatVenueLines(show);
    const judgeByClass = await loadClassJudgeNames(
      entries.map(e => e.class_id as string | null).filter((id): id is string => !!id)
    );

    // Build email payload
    const emailData = {
      exhibitorName: `${person.first_name} ${person.last_name}`,
      showName: show.name,
      showDate,
      showLocation: showLocation || undefined,
      entries: entries.map(e => ({
        dogName:
          (e.dogs as { call_name?: string; name: string })?.call_name ||
          (e.dogs as { name: string })?.name ||
          'Unknown',
        className: (e.classes as { name: string })?.name || 'Unknown',
        classLevel: (e.classes as { level?: string })?.level || undefined,
        judgeName: judgeByClass.get(e.class_id as string) ?? null,
        // cents, matching subtotal/platformFee/total below
        entryFee: receiptEntryFeeCents(e.entry_fee, authoritative.omitUnverifiedEntryFees === true),
      })),
      subtotal: authoritative.subtotalCents,
      serviceFee: authoritative.serviceFeeCents,
      total: authoritative.totalCents,
      refundPendingCents: authoritative.refundPendingCents,
      confirmationNumber: authoritative.confirmationNumber,
      entriesUrl: myShowsUrl(Deno.env.get('SITE_URL')),
    };

    if (!resendApiKey) {
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'email_not_configured' });
      return false;
    }

    // This webhook has already resolved the cart, exhibitor, show, entries,
    // and paid totals server-side. Send directly with a stable idempotency key;
    // the generic send-email endpoint intentionally rejects service-role calls.
    const receipt: ReceiptContent = {
      subject: `Entry received - ${show.name}`,
      html: renderStripeEntryConfirmationEmail(emailData),
    };
    renderedReceipt = receipt;
    const response = await sendResendEmailWithRetry({
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${resendApiKey}`,
        'Idempotency-Key': `stripe-entry-confirmation-${session.id}`,
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: person.email,
        subject: receipt.subject,
        html: receipt.html,
        ...secretaryReplyTo(
          await resolveSecretaryEmail(
            supabase as unknown as SecretaryLookupClient,
            cart.show_id,
            show.secretary_email
          )
        ),
      }),
    });

    if (!response.ok) {
      await response.text();
      console.error('Failed to send confirmation email:', response.status);
      await recordDeliveryAttempt({
        status: 'failed',
        errorMessage: `provider_http_${response.status}`,
      });
      // No stamp on a failed send; the card receipt retries through the cart replay
      // (cart_fulfillments.receipt_sent_at), and the entry's pre-show confirmation is untouched.
      return false;
    }

    console.log('Confirmation email sent');
    providerAccepted = true;

    // MYK9-1963: stamp every entry this receipt covered on the receipt's own marker
    // (entries.receipt_email_*), never confirmation_email_*: the pre-show confirmation
    // is a separate email and still goes to card payers on the confirmation date. Resend returns an
    // `id` for the accepted message;
    // fall back to null if the body is missing/unparseable rather than
    // failing the whole webhook over a non-critical read.
    let messageId: string | null = null;
    try {
      const result = (await response.json()) as { id?: string };
      messageId = result?.id ?? null;
    } catch (parseError) {
      console.error('Could not parse send-email response for message id:', parseError);
    }

    await recordDeliveryAttempt({ status: 'sent', messageId });

    const stampPayload = buildReceiptStampPayload({
      sendSucceeded: true,
      messageId,
      nowIso: new Date().toISOString(),
    });
    if (stampPayload) {
      const { error: stampError } = await supabase
        .from('entries')
        .update(stampPayload)
        .in('id', entryIds);
      if (stampError) {
        // Logged, not thrown: the worst case is a missing marker, not a lost payment. Per task
        // 3.2's explicit expansion, a stamp write failure must not fail the
        // webhook.
        console.error(
          `Failed to stamp receipt_email_* for entries [${entryIds.join(', ')}]:`,
          stampError
        );
      }
    }
  } catch (error) {
    console.error('Error sending confirmation email:', error);
    if (!deliveryAttemptRecorded) {
      await recordDeliveryAttempt({ status: 'failed', errorMessage: 'email_delivery_error' });
    }
    // Don't throw - email failure shouldn't fail the payment processing
  }
  return providerAccepted;
}
