/** A machine reason code: no spaces, lowercase letters, digits and underscores. */
const CODE_PATTERN = /^[a-z0-9_]+$/;

export const NO_EMAIL_ADDRESS_CODE = 'missing_recipient';
export const NO_EMAIL_ADDRESS_TEXT = 'No email address on file';

/** Codes the email functions write to `email_log.error_message`, in plain words. */
const KNOWN_REASONS: Record<string, string> = {
  email_delivery_error: 'the email service could not send it',
  email_not_configured: 'email sending is not set up',
  recipient_unresolved: 'no recipient could be found',
  recipient_unavailable: 'no recipient could be found',
};

export function isMissingRecipient(reason: string | undefined): boolean {
  return reason?.trim() === NO_EMAIL_ADDRESS_CODE;
}

/**
 * Plain words for a stored failure reason, or undefined when there is nothing
 * safe to show. Free text (has spaces) passes through; an unknown code never
 * reaches the screen.
 */
export function describeEmailFailureReason(reason: string | undefined): string | undefined {
  const text = reason?.trim();
  if (!text) return undefined;
  if (!CODE_PATTERN.test(text)) return text;
  if (KNOWN_REASONS[text]) return KNOWN_REASONS[text];
  if (/^provider_http_\d+$/.test(text)) return 'the email service refused it';
  return undefined;
}
