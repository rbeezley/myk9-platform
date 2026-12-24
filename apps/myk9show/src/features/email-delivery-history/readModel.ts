import type { LifecycleEmailStepType } from '@/features/lifecycle-emails/types';

export type EmailDeliveryStatus =
  'delivered' | 'sent' | 'bounced' | 'failed' | 'complained' | 'unavailable';

export interface EmailDeliveryRpcRow {
  id: string;
  show_id: string;
  source_kind: string;
  lifecycle_step_type: string | null;
  related_id: string | null;
  recipient_name: string | null;
  recipient_email: string | null;
  attempted_at: string;
  status_updated_at: string | null;
  delivery_status: string;
  failure_summary: string | null;
}

export interface EmailDeliveryHistoryRow {
  id: string;
  showId: string;
  sourceKind: string;
  /** The record the email is about; a receipt's is its registration. */
  relatedId: string | null;
  typeLabel: string;
  recipient: string;
  attemptedAt: string;
  relevantAt: string;
  status: EmailDeliveryStatus;
  statusLabel: string;
  failureSummary: string | null;
  recoveryHref: string | null;
}

export function normalizeEmailDeliveryRow(row: EmailDeliveryRpcRow): EmailDeliveryHistoryRow {
  const status = normalizeStatus(row.delivery_status);
  return {
    id: row.id,
    showId: row.show_id,
    sourceKind: row.source_kind,
    relatedId: row.related_id,
    typeLabel: getEmailTypeLabel(row.source_kind, row.lifecycle_step_type),
    recipient: formatRecipient(row.recipient_name, row.recipient_email),
    attemptedAt: row.attempted_at,
    relevantAt: row.status_updated_at ?? row.attempted_at,
    status,
    statusLabel: getEmailDeliveryStatusPresentation(status).label,
    failureSummary: row.failure_summary,
    recoveryHref: getEmailRecoveryHref(row.source_kind, row.show_id),
  };
}

export function getEmailDeliveryStatusPresentation(status: string): {
  kind: EmailDeliveryStatus;
  label: string;
  description: string;
} {
  switch (normalizeStatus(status)) {
    case 'delivered':
      return {
        kind: 'delivered',
        label: 'Delivered',
        description: 'The provider confirmed delivery.',
      };
    case 'sent':
      return {
        kind: 'sent',
        label: 'Sent — awaiting delivery confirmation',
        description: 'The provider accepted the email; delivery is not confirmed yet.',
      };
    case 'bounced':
    case 'failed':
    case 'complained':
      return {
        kind: 'failed',
        label: 'Needs attention',
        description: 'This email needs review.',
      };
    case 'unavailable':
      return {
        kind: 'unavailable',
        label: 'Status unavailable',
        description: 'The provider returned a status this history does not recognize.',
      };
  }
}

/**
 * MYK9-2403: what the secretary does about a failed email, in plain words, on the entry form.
 * The Messages list keeps the provider-neutral summary; this is the same status, said as a next step.
 */
export function getExhibitorEmailAdvice(
  status: string,
  person: 'exhibitor' | 'judge' = 'exhibitor'
): string {
  switch (normalizeStatus(status)) {
    case 'bounced':
      return `This didn’t arrive. ${getEmailAdviceNextStep(status, person)}`;
    case 'complained':
      return getEmailAdviceNextStep(status, person);
    default:
      return `This couldn’t be sent. ${getEmailAdviceNextStep(status, person)}`;
  }
}

/**
 * The advice without its "this didn't arrive" lead, for a surface whose own sentence already says
 * the email did not arrive (MYK9-2713, the judge's record). Same mapping, so the wording stays one.
 */
export function getEmailAdviceNextStep(
  status: string,
  person: 'exhibitor' | 'judge' = 'exhibitor'
): string {
  // The provider blocks a suppressed address (earlier bounces or a spam complaint): the same send will not reach
  // them again (MYK9-2713), so this is said before the general "couldn't be sent" advice.
  if (status.toLowerCase() === 'suppressed') {
    return `The email provider is blocking this address, so sending it again will not reach the ${person}. Correct the address, or pass it on another way.`;
  }
  switch (normalizeStatus(status)) {
    case 'bounced':
      return `The address may be wrong: check it with the ${person}.`;
    case 'complained':
      return `The ${person} marked this as spam. Reach them another way before sending more.`;
    default:
      return `Check the address with the ${person}, then send it again.`;
  }
}

export function getEmailRecoveryHref(sourceKind: string, showId: string): string | null {
  switch (sourceKind) {
    case 'registration_confirmation':
    case 'heritage_confirmation':
    case 'show_reminder':
    case 'entry_decision':
      return `/shows/${showId}/entries`;
    case 'lifecycle':
      return `/secretary/messages?showId=${showId}&view=email#scheduled-emails`;
    case 'waitlist_notification':
      return `/shows/${showId}/entries?tab=waitlist`;
    case 'registry_results_submission':
      return `/shows/${showId}/results?step=submit`;
    case 'registry_deadline_reminder':
      return `/shows/${showId}/results#finish-the-show`;
    default:
      return null;
  }
}

function normalizeStatus(status: string): EmailDeliveryStatus {
  switch (status.toLowerCase()) {
    case 'delivered':
      return 'delivered';
    case 'sent':
      return 'sent';
    case 'bounced':
      return 'bounced';
    case 'failed':
      return 'failed';
    case 'complained':
      return 'complained';
    default:
      return 'unavailable';
  }
}

function formatRecipient(name: string | null, email: string | null): string {
  const safeName = name?.trim();
  const safeEmail = email?.trim();
  if (safeName && safeEmail) return `${safeName} (${safeEmail})`;
  return safeName || safeEmail || 'Details unavailable';
}

/**
 * MYK9-3501: each automatic email named in plain words. Typed by step so a new step cannot ship
 * without a label.
 */
const LIFECYCLE_TYPE_LABELS: Record<LifecycleEmailStepType, string> = {
  accepted: 'Entry accepted',
  waitlisted: 'Entry waitlisted',
  two_week_reminder: 'Two-week reminder',
  day_before_reminder: 'Day-before reminder',
  results_available: 'Results available',
  registration_number_needed: 'Registration number needed',
  // MYK9-2124: sent by the server on its own, so it names what happened to the show.
  show_changed: 'Date or venue changed',
  // MYK9-2125: the same, when a class's judge changes.
  judge_changed: 'Judge changed',
  // MYK9-2126: and when the secretary edits, moves or pulls their entry.
  entry_changed: 'Entry changed',
  // MYK9-2001: when she pulls or withdraws.
  pulled_out: 'Pulled out',
  // MYK9-2249: and when the secretary denies a refund.
  refund_denied: 'Refund denied',
  // MYK9-2127: and when the show is cancelled.
  show_cancelled: 'Show cancelled',
};

function getEmailTypeLabel(sourceKind: string, lifecycleStepType: string | null): string {
  if (sourceKind === 'lifecycle' && lifecycleStepType) {
    return LIFECYCLE_TYPE_LABELS[lifecycleStepType as LifecycleEmailStepType] ?? 'Email';
  }
  switch (sourceKind) {
    // MYK9-1999: the exhibitor's two entry emails, in the words her own email uses.
    case 'registration_confirmation':
      return 'Receipt';
    case 'heritage_confirmation':
      return 'Full confirmation';
    case 'show_reminder':
      return 'Reminder';
    case 'entry_decision':
      return 'Message from the secretary';
    case 'waitlist_notification':
      return 'Waitlist notification';
    case 'registry_results_submission':
      return 'Results submission';
    case 'show_message':
      return 'Show message';
    case 'registry_deadline_reminder':
      return 'Results deadline reminder';
    // MYK9-1977: the secretary emailed a judge their record for a trial day.
    case 'judge_record':
      return "Judge's record";
    default:
      return 'Email';
  }
}

export function formatAttemptTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}
