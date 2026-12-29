import { describe, expect, it, vi } from 'vitest';
import {
  buildWaitlistNotificationContent,
  formatTrialLabel,
  parseWaitlistNotificationPayload,
  redactWaitlistDeliveryError,
  runWaitlistDeliveryChannels,
  shouldDeliverWaitlistEvent,
} from './waitlistNotification';

const payload = {
  event_id: '00000000-0000-4000-8000-000000000001',
  waitlist_entry_id: '00000000-0000-4000-8000-000000000002',
  event_type: 'offered',
} as const;

describe('parseWaitlistNotificationPayload', () => {
  it('accepts the durable event identity and supported event type', () => {
    expect(parseWaitlistNotificationPayload(payload)).toEqual(payload);
  });

  it.each([
    [{ ...payload, event_id: 'not-a-uuid' }],
    [{ ...payload, waitlist_entry_id: '' }],
    [{ ...payload, event_type: 'paid' }],
    [{}],
  ])('rejects an invalid dispatcher payload', candidate => {
    expect(() => parseWaitlistNotificationPayload(candidate)).toThrow('Invalid payload');
  });
});

describe('buildWaitlistNotificationContent', () => {
  it.each([
    ['offered', 'A spot is ready for you', 'Complete your entry'],
    ['reminder', 'Your waitlist spot is still waiting', 'Complete your entry'],
    ['expired', 'Your waitlist offer has ended', 'View your entries'],
  ] as const)(
    'builds calm %s email and push copy with the My Entries deep link',
    (eventType, title, actionLabel) => {
      const content = buildWaitlistNotificationContent({
        eventType,
        waitlistEntryId: payload.waitlist_entry_id,
        recipientName: 'Taylor',
        dogName: 'Scout',
        className: 'Novice Interior',
        showName: 'Summer Scent Trial',
        expiresAt: '2026-07-15T18:00:00.000Z',
        timezone: 'America/Denver',
        appOrigin: 'https://myk9show.com',
      });

      expect(content.title).toBe(title);
      expect(content.actionLabel).toBe(actionLabel);
      expect(content.actionUrl).toBe(
        `https://myk9show.com/exhibitor/entries?waitlistOffer=${payload.waitlist_entry_id}`
      );
      expect(content.emailHtml).toContain('Scout');
      expect(content.emailHtml).toContain('Novice Interior');
      expect(content.emailHtml).toContain(content.actionUrl);
      expect(content.emailHtml).not.toContain('checkout.stripe.com');
    }
  );
});

describe('offered copy (MYK9-1013)', () => {
  const build = (expiresAt: string | null) =>
    buildWaitlistNotificationContent({
      eventType: 'offered',
      waitlistEntryId: payload.waitlist_entry_id,
      recipientName: 'Taylor',
      dogName: 'Scout',
      className: 'Novice Interior',
      showName: 'Summer Scent Trial',
      expiresAt,
      timezone: 'America/Denver',
      appOrigin: 'https://myk9show.com',
    });

  it('tells the exhibitor the deadline and that they pay only if they claim it', () => {
    const content = build('2026-07-15T18:00:00.000Z');
    expect(content.body).toBe(
      'A spot opened for Scout in Novice Interior at Summer Scent Trial. Claim it by paying before Jul 15, 2026, 12:00 PM MDT. You pay for this spot only if you claim it.'
    );
    expect(content.emailHtml).toContain('You pay for this spot only if you claim it.');
  });

  it('still reads correctly when the offer has no deadline', () => {
    expect(build(null).body).toContain('Claim it by paying before the offer ends.');
  });
});

// Same fallback as the app (getTrialTimezone) and the in-app offer message, so
// a trial with no usable timezone shows one deadline everywhere.
describe('deadline timezone fallback', () => {
  const deadlineFor = (timezone: string | null) =>
    buildWaitlistNotificationContent({
      eventType: 'offered',
      waitlistEntryId: payload.waitlist_entry_id,
      recipientName: 'Taylor',
      dogName: 'Scout',
      className: 'Novice Interior',
      showName: 'Summer Scent Trial',
      expiresAt: '2026-07-15T18:00:00.000Z',
      timezone,
      appOrigin: 'https://myk9show.com',
    }).body;

  it.each([[null], [''], ['America/Nowhere-1']])(
    'falls back to America/New_York for %j',
    timezone => {
      expect(deadlineFor(timezone)).toContain('Jul 15, 2026, 2:00 PM EDT');
    }
  );
});

describe('shouldDeliverWaitlistEvent', () => {
  const activeOffer = {
    eventType: 'reminder' as const,
    eventOfferCycleAt: '2026-07-13T01:00:00.000Z',
    currentOfferCycleAt: '2026-07-13T01:00:00+00:00',
    waitlistStatus: 'offered',
    joinedVia: 'online',
    entryStatus: 'pending-payment',
    paymentStatus: 'pending',
    expiresAt: '2026-07-15T01:00:00.000Z',
    nowMs: Date.parse('2026-07-14T01:00:00.000Z'),
    deletedAt: [null, null, null, null],
  };

  // MYK9-3725: a queued or retried event must not reach anyone once its show is deleted.
  it.each(['offered', 'reminder', 'expired', 'withdrawn'] as const)(
    'never delivers a %s event when the entry, class, trial or show is deleted',
    eventType => {
      const waitlistStatus =
        eventType === 'expired' || eventType === 'withdrawn' ? eventType : 'offered';
      const state = { ...activeOffer, eventType, waitlistStatus };
      expect(shouldDeliverWaitlistEvent(state)).toBe(true);
      for (let index = 0; index < 4; index += 1) {
        const deletedAt = [null, null, null, null] as (string | null)[];
        deletedAt[index] = '2026-07-13T12:00:00.000Z';
        expect(shouldDeliverWaitlistEvent({ ...state, deletedAt })).toBe(false);
      }
    }
  );

  it('delivers only the current active unpaid offer cycle', () => {
    expect(shouldDeliverWaitlistEvent(activeOffer)).toBe(true);
    expect(shouldDeliverWaitlistEvent({ ...activeOffer, paymentStatus: 'paid' })).toBe(false);
    expect(shouldDeliverWaitlistEvent({ ...activeOffer, waitlistStatus: 'expired' })).toBe(false);
    expect(
      shouldDeliverWaitlistEvent({
        ...activeOffer,
        currentOfferCycleAt: '2026-07-16T01:00:00.000Z',
      })
    ).toBe(false);
  });

  it('delivers expiry only for the matching unpaid expired cycle', () => {
    expect(
      shouldDeliverWaitlistEvent({
        ...activeOffer,
        eventType: 'expired',
        waitlistStatus: 'expired',
        nowMs: Date.parse('2026-07-16T01:00:00.000Z'),
      })
    ).toBe(true);
  });
});

// MYK9-1001 (owner decision 2026-10-05): a withdrawal reaches the exhibitor through the offer's
// email/push channels, naming the dog, the class and the trial, in the club's voice.
describe('withdrawn notice (MYK9-1001)', () => {
  const withdrawn = buildWaitlistNotificationContent({
    eventType: 'withdrawn',
    waitlistEntryId: payload.waitlist_entry_id,
    recipientName: 'Taylor',
    dogName: 'Scout',
    className: 'Novice Interior',
    showName: 'Summer Scent Trial',
    expiresAt: '2026-07-15T18:00:00.000Z',
    timezone: 'America/Denver',
    trialLabel: formatTrialLabel({ name: 'Saturday Trial', date: '2026-10-10' }),
    appOrigin: 'https://myk9show.com',
  });

  it('says the club withdrew the spot for the dog, class and trial, and that nothing is due', () => {
    expect(withdrawn.title).toBe('Your waitlist offer was withdrawn');
    expect(withdrawn.body).toBe(
      'The club withdrew the spot offered for Scout in Novice Interior (Saturday Trial · Sat, Oct 10, 2026) at Summer Scent Trial. No payment is due, and the payment link no longer works.'
    );
    expect(withdrawn.emailHtml).toContain('Hi Taylor,');
    expect(withdrawn.emailHtml).toContain(
      'No payment is due, and the payment link no longer works.'
    );
    // No pay-by deadline on a withdrawn offer.
    expect(withdrawn.emailHtml).not.toContain('Held until');
    expect(withdrawn.actionUrl).toBe(
      `https://myk9show.com/exhibitor/entries?waitlistOffer=${payload.waitlist_entry_id}`
    );
  });

  it('accepts the withdrawn event type', () => {
    expect(
      parseWaitlistNotificationPayload({ ...payload, event_type: 'withdrawn' }).event_type
    ).toBe('withdrawn');
  });

  it('delivers only for a row that is still withdrawn, and never for a mail-in or paid row', () => {
    const state = {
      eventType: 'withdrawn' as const,
      eventOfferCycleAt: '2026-07-13T01:00:00.000Z',
      currentOfferCycleAt: '2026-07-13T01:00:00+00:00',
      waitlistStatus: 'withdrawn',
      joinedVia: 'online',
      entryStatus: 'promotion-expired',
      paymentStatus: 'pending',
      expiresAt: '2026-07-15T01:00:00.000Z',
      nowMs: Date.parse('2026-07-14T01:00:00.000Z'),
      deletedAt: [null, null, null, null],
    };
    expect(shouldDeliverWaitlistEvent(state)).toBe(true);
    expect(shouldDeliverWaitlistEvent({ ...state, waitlistStatus: 'offered' })).toBe(false);
    expect(shouldDeliverWaitlistEvent({ ...state, joinedVia: 'mail_in' })).toBe(false);
    expect(shouldDeliverWaitlistEvent({ ...state, paymentStatus: 'paid' })).toBe(false);
  });

  it('labels a trial by name and calendar date, with either part missing', () => {
    expect(formatTrialLabel({ name: 'Saturday Trial', date: '2026-10-10' })).toBe(
      'Saturday Trial · Sat, Oct 10, 2026'
    );
    expect(formatTrialLabel({ name: null, date: '2026-10-10' })).toBe('Sat, Oct 10, 2026');
    expect(formatTrialLabel({ name: 'Saturday Trial', date: null })).toBe('Saturday Trial');
    expect(formatTrialLabel(null)).toBeNull();
  });
});

describe('runWaitlistDeliveryChannels', () => {
  it('still attempts push when email fails', async () => {
    const email = vi.fn().mockRejectedValue({ channel: 'email', statusCode: 503 });
    const push = vi.fn().mockResolvedValue(undefined);

    await expect(
      runWaitlistDeliveryChannels([
        { name: 'email', deliver: email },
        { name: 'push', deliver: push },
      ])
    ).resolves.toEqual(['email_http_503']);
    expect(email).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledOnce();
  });
});

describe('redactWaitlistDeliveryError', () => {
  it('retains only a bounded failure category without provider details', () => {
    expect(
      redactWaitlistDeliveryError(
        new Error('Resend rejected secret@example.com using re_very-secret-provider-token')
      )
    ).toBe('delivery_error');
    expect(redactWaitlistDeliveryError({ channel: 'push', statusCode: 410 })).toBe('push_http_410');
  });
});

describe('offered preview (MYK9-2654)', () => {
  const preheader = (html: string) =>
    html.match(/<body[^>]*>\s*<div style="display: none[^"]*">(.*?)&#847;/s)?.[1];

  const build = (eventType: 'offered' | 'reminder') =>
    buildWaitlistNotificationContent({
      eventType,
      waitlistEntryId: payload.waitlist_entry_id,
      recipientName: 'Taylor',
      dogName: 'Scout <3',
      className: 'Novice Interior',
      showName: 'Summer Scent Trial',
      expiresAt: '2026-07-15T18:00:00.000Z',
      timezone: 'America/Denver',
      appOrigin: 'https://myk9show.com',
    });

  it('names the dog, class and deadline, escaped', () => {
    expect(preheader(build('offered').emailHtml)).toBe(
      'A spot opened for Scout &lt;3 in Novice Interior. Claim it by Jul 15, 2026, 12:00 PM MDT.'
    );
  });

  it('only the offered event carries a preview', () => {
    expect(preheader(build('reminder').emailHtml)).toBeUndefined();
  });
});
