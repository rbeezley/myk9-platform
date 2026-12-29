import { brandedEmail, brandedEmailButton } from '../_shared/brandedEmail.ts';

// 'withdrawn': the club took the offer back (MYK9-1001).
export type WaitlistNotificationEventType = 'offered' | 'reminder' | 'expired' | 'withdrawn';

export interface WaitlistNotificationPayload {
  event_id: string;
  waitlist_entry_id: string;
  event_type: WaitlistNotificationEventType;
}

export interface WaitlistNotificationContent {
  title: string;
  subject: string;
  body: string;
  actionLabel: string;
  actionUrl: string;
  emailHtml: string;
}

export interface WaitlistDeliveryState {
  eventType: WaitlistNotificationEventType;
  eventOfferCycleAt: string;
  currentOfferCycleAt: string | null;
  waitlistStatus: string | null;
  joinedVia: string | null;
  entryStatus: string | null;
  paymentStatus: string | null;
  expiresAt: string | null;
  nowMs: number;
  /** `deleted_at` of the offered entry, its class, trial and show. */
  deletedAt: (string | null | undefined)[];
}

export interface WaitlistDeliveryChannel {
  name: 'email' | 'push';
  deliver: () => Promise<void>;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EVENT_TYPES = new Set<WaitlistNotificationEventType>([
  'offered',
  'reminder',
  'expired',
  'withdrawn',
]);

export function parseWaitlistNotificationPayload(value: unknown): WaitlistNotificationPayload {
  if (!value || typeof value !== 'object') throw new Error('Invalid payload');
  const candidate = value as Record<string, unknown>;
  if (
    typeof candidate.event_id !== 'string' ||
    !UUID_PATTERN.test(candidate.event_id) ||
    typeof candidate.waitlist_entry_id !== 'string' ||
    !UUID_PATTERN.test(candidate.waitlist_entry_id) ||
    typeof candidate.event_type !== 'string' ||
    !EVENT_TYPES.has(candidate.event_type as WaitlistNotificationEventType)
  ) {
    throw new Error('Invalid payload');
  }

  return {
    event_id: candidate.event_id,
    waitlist_entry_id: candidate.waitlist_entry_id,
    event_type: candidate.event_type as WaitlistNotificationEventType,
  };
}

export function buildWaitlistNotificationContent(input: {
  eventType: WaitlistNotificationEventType;
  waitlistEntryId: string;
  recipientName: string;
  dogName: string;
  className: string;
  showName: string;
  expiresAt: string | null;
  timezone: string | null;
  /** "Saturday Trial · Sat, Oct 10, 2026": shows repeat a class across trials. */
  trialLabel?: string | null;
  appOrigin: string;
}): WaitlistNotificationContent {
  const actionUrl = `${input.appOrigin.replace(/\/$/, '')}/exhibitor/entries?waitlistOffer=${encodeURIComponent(input.waitlistEntryId)}`;
  const copy = eventCopy(input.eventType);
  const deadline = input.expiresAt
    ? formatDeadline(new Date(input.expiresAt), normalizeTimeZone(input.timezone))
    : null;
  const deadlineHtml =
    input.eventType !== 'expired' && input.eventType !== 'withdrawn' && deadline
      ? `<p style="margin:16px 0;color:#78350f"><strong>Held until:</strong> ${escapeHtml(deadline)}</p>`
      : '';

  const entryClass = input.trialLabel
    ? `${input.className} (${input.trialLabel})`
    : input.className;
  const body = copy.body(input.dogName, entryClass, input.showName, deadline);

  return {
    title: copy.title,
    subject: `${copy.title} — ${input.showName}`,
    body,
    actionLabel: copy.actionLabel,
    actionUrl,
    emailHtml: brandedEmail({
      title: escapeHtml(copy.title),
      ...(input.eventType === 'offered'
        ? {
            preview: escapeHtml(
              `A spot opened for ${input.dogName} in ${entryClass}.${deadline ? ` Claim it by ${deadline}.` : ''}`
            ),
          }
        : {}),
      body: `<p>Hi ${escapeHtml(input.recipientName || 'there')},</p>
<p>${escapeHtml(body)}</p>
${deadlineHtml}
${brandedEmailButton(escapeHtml(actionUrl), escapeHtml(copy.actionLabel))}
<p style="color:#6b7280;font-size:14px">You can always return to My Entries to check the current status.</p>`,
    }),
  };
}

/**
 * "Jul 15, 2026, 12:00 PM CDT": the show's local time, named, so an exhibitor in
 * another zone does not read the cutoff as their own time.
 */
function formatDeadline(at: Date, timeZone: string): string {
  const local = at.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const zone = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
    .formatToParts(at)
    .find(part => part.type === 'timeZoneName')?.value;
  return zone ? `${local} ${zone}` : local;
}

/**
 * "Saturday Trial · Sat, Oct 10, 2026" — the same label the app and the in-app
 * message use (trials.date is a calendar date, so it is read in UTC).
 */
export function formatTrialLabel(
  trial: { name: string | null; date: string | null } | null | undefined
): string | null {
  if (!trial) return null;
  const parsed = trial.date ? new Date(`${trial.date}T00:00:00Z`) : null;
  const date =
    parsed && Number.isFinite(parsed.getTime())
      ? parsed.toLocaleDateString('en-US', {
          timeZone: 'UTC',
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : null;
  const label = [trial.name?.trim() || null, date].filter(Boolean).join(' · ');
  return label || null;
}

export function shouldDeliverWaitlistEvent(state: WaitlistDeliveryState): boolean {
  const eventCycleMs = Date.parse(state.eventOfferCycleAt);
  const currentCycleMs = state.currentOfferCycleAt ? Date.parse(state.currentOfferCycleAt) : NaN;
  if (
    // MYK9-3725: a queued or retried event says nothing about a deleted show.
    state.deletedAt.some(Boolean) ||
    state.joinedVia === 'mail_in' ||
    !Number.isFinite(eventCycleMs) ||
    eventCycleMs !== currentCycleMs ||
    state.paymentStatus === 'paid'
  ) {
    return false;
  }

  if (state.eventType === 'expired') {
    return state.waitlistStatus === 'expired';
  }

  if (state.eventType === 'withdrawn') {
    return state.waitlistStatus === 'withdrawn';
  }

  if (
    state.waitlistStatus !== 'offered' ||
    state.entryStatus !== 'pending-payment' ||
    !state.expiresAt
  ) {
    return false;
  }

  const expiresAtMs = Date.parse(state.expiresAt);
  return Number.isFinite(expiresAtMs) && state.nowMs < expiresAtMs;
}

export async function runWaitlistDeliveryChannels(
  channels: WaitlistDeliveryChannel[]
): Promise<string[]> {
  const results = await Promise.allSettled(channels.map(channel => channel.deliver()));
  return results.flatMap((result, index) =>
    result.status === 'rejected'
      ? [redactWaitlistDeliveryError(result.reason) || `${channels[index].name}_delivery_error`]
      : []
  );
}

export function redactWaitlistDeliveryError(error: unknown): string {
  if (error && typeof error === 'object') {
    const candidate = error as { channel?: unknown; statusCode?: unknown };
    if (
      (candidate.channel === 'email' || candidate.channel === 'push') &&
      typeof candidate.statusCode === 'number'
    ) {
      return `${candidate.channel}_http_${candidate.statusCode}`;
    }
  }
  return 'delivery_error';
}

interface EventCopy {
  title: string;
  actionLabel: string;
  body: (dog: string, entryClass: string, show: string, deadline: string | null) => string;
}

function eventCopy(eventType: WaitlistNotificationEventType): EventCopy {
  switch (eventType) {
    case 'offered':
      return {
        title: 'A spot is ready for you',
        actionLabel: 'Complete your entry',
        body: (dog: string, entryClass: string, show: string, deadline: string | null) =>
          `A spot opened for ${dog} in ${entryClass} at ${show}. Claim it by paying before ${deadline ?? 'the offer ends'}. You pay for this spot only if you claim it.`,
      };
    case 'reminder':
      return {
        title: 'Your waitlist spot is still waiting',
        actionLabel: 'Complete your entry',
        body: (dog: string, entryClass: string, show: string) =>
          `There is still time to complete ${dog}'s entry in ${entryClass} at ${show}.`,
      };
    case 'withdrawn':
      return {
        title: 'Your waitlist offer was withdrawn',
        actionLabel: 'View your entries',
        body: (dog: string, entryClass: string, show: string) =>
          `The club withdrew the spot offered for ${dog} in ${entryClass} at ${show}. No payment is due, and the payment link no longer works.`,
      };
    case 'expired':
      return {
        title: 'Your waitlist offer has ended',
        actionLabel: 'View your entries',
        body: (dog: string, entryClass: string, show: string) =>
          `${dog}'s offer for ${entryClass} at ${show} has ended. No payment was taken.`,
      };
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>'"]/g, character => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;',
    };
    return entities[character];
  });
}

function normalizeTimeZone(timezone: string | null): string {
  if (!timezone) return 'America/New_York';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
    return timezone;
  } catch {
    return 'America/New_York';
  }
}
