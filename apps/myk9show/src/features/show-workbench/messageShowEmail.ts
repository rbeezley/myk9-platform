import type { MessageShowRecipientType } from './messageShow';

// What send-targeted-message reports about the "also send by email" option.
export interface MessageShowEmailResult {
  recipients: number;
  sent: number;
  failed: number;
  /** People in the audience with no usable email address on file, by name. */
  missing: string[];
  /** The email went out but could not be recorded in Email delivery history. */
  logFailed: boolean;
}

/** One send, channel by channel, as send-targeted-message reports it. */
export interface TargetedSendResult {
  /** Inbox messages created (0 for an email-only send). */
  inboxSent: number;
  pushSent: number;
  /** Distinct people reached by an inbox copy or an email that actually went out. */
  peopleReached: number;
  email: MessageShowEmailResult | null;
}

export function parseTargetedSendResult(data: unknown): TargetedSendResult {
  const row = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    inboxSent: Number(row.inbox_sent ?? 0),
    pushSent: Number(row.push_sent ?? 0),
    peopleReached: Number(row.people_reached ?? 0),
    email: parseMessageShowEmailResult(data),
  };
}

export function parseMessageShowEmailResult(data: unknown): MessageShowEmailResult | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  if (typeof row.email_recipients !== 'number') return null;
  return {
    recipients: row.email_recipients,
    sent: Number(row.email_sent ?? 0),
    failed: Number(row.email_failed ?? 0),
    missing: Array.isArray(row.email_missing)
      ? row.email_missing.filter((name): name is string => typeof name === 'string')
      : [],
    logFailed: row.email_log_failed === true,
  };
}

export function describeEmailAudience(
  recipient: MessageShowRecipientType,
  classLabel?: string | null
): string {
  if (recipient === 'checked_in') return 'everyone checked in';
  if (recipient === 'class') return `exhibitors in ${classLabel?.trim() || 'this class'}`;
  return 'everyone in the show';
}

export function peopleLabel(count: number): string {
  return `${count} ${count === 1 ? 'person' : 'people'}`;
}

function missingSentence(missing: string[]): string {
  return `No usable email address on file for ${peopleLabel(missing.length)}: ${missing.join(', ')}.`;
}

/** The one-person promise before Send: who gets the email, or that they cannot be emailed. */
export function buildPersonEmailCopy(name: string, preview: MessageShowEmailResult): string {
  return preview.recipients > 0
    ? `Will email ${name}.`
    : `${name} has no usable email address on file, so no email will be sent.`;
}

/** Plain-words promise shown before Send: who gets the email, and who cannot. */
export function buildEmailAudienceCopy(audience: string, preview: MessageShowEmailResult): string {
  if (preview.recipients === 0) {
    return `No one in ${audience} has a usable email address on file, so no email will be sent. ${missingSentence(preview.missing)}`.trim();
  }
  const base = `Will also email ${peopleLabel(preview.recipients)} in ${audience}.`;
  return preview.missing.length ? `${base} ${missingSentence(preview.missing)}` : base;
}

/**
 * The composer's send button says who the tap reaches (MYK9-2963): "Send to everyone in the show",
 * or, once the email count is known, "Send to everyone in the show, email 42 people" (the audience stays; the count is only the email half). The count is the server's own
 * dry-run answer, so the label never promises an email nobody can get.
 */
export function buildSendButtonLabel(input: {
  audience: string;
  personName?: string | undefined;
  emailPreview?: MessageShowEmailResult | undefined;
}): string {
  const { audience, personName, emailPreview } = input;
  if (personName) {
    return emailPreview && emailPreview.recipients > 0
      ? `Send and email ${personName}`
      : `Send to ${personName}`;
  }
  if (emailPreview && emailPreview.recipients > 0) {
    return `Send to ${audience}, email ${peopleLabel(emailPreview.recipients)}`;
  }
  return `Send to ${audience}`;
}
