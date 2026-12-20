import { describe, expect, it } from 'vitest';
import {
  MESSAGE_TOAST_MAX_AGE_MS,
  messagePreviewText,
  messageToastPayload,
} from '../messagePreview';

const OFFER =
  'A spot opened for Scout in Novice Interior. You have 48 hours to pay (until Fri, Dec 4, 6:00 PM CST). ' +
  'You pay for this spot only if you claim it. Complete payment to claim it: ' +
  'https://checkout.stripe.com/c/pay/cs_test_a1b2c3#fidkdWxOYHwnPyd1blpxYHZxWjA0';

const sentAt = Date.parse('2026-12-04T18:00:00.000Z');
const message = (extra: Partial<{ body: string; created_at: string }> = {}) => ({
  id: 'm1',
  body: OFFER,
  created_at: new Date(sentAt).toISOString(),
  sender_name: 'Laura Lee',
  ...extra,
});

describe('messagePreviewText', () => {
  it('drops a raw checkout address and closes the sentence', () => {
    const text = messagePreviewText(OFFER, 400);
    expect(text).not.toMatch(/https?:|stripe|cs_test/);
    expect(text.endsWith('Complete payment to claim it.')).toBe(true);
  });

  it('leaves a message without an address as written', () => {
    expect(messagePreviewText('See you at ring 2.')).toBe('See you at ring 2.');
    expect(messagePreviewText('Thanks')).toBe('Thanks');
  });

  it('adds no period when only line breaks were folded', () => {
    expect(messagePreviewText('Hi\nSee you Saturday')).toBe('Hi See you Saturday');
  });

  it('keeps the brackets and words around an address in mid-sentence', () => {
    expect(messagePreviewText('Premium (https://x.com/a) posted')).toBe('Premium posted.');
    expect(messagePreviewText('Visit https://x.com/a, then reply')).toBe('Visit, then reply.');
  });

  it('says a link was sent when the message is only a link', () => {
    expect(messagePreviewText('https://checkout.stripe.com/c/pay/cs_test_1')).toBe('Sent a link.');
  });

  it('shortens a long preview at the limit with an ellipsis', () => {
    const text = messagePreviewText('word '.repeat(60), 20);
    expect(text.length).toBeLessThanOrEqual(20);
    expect(text.endsWith('…')).toBe(true);
  });
});

describe('messageToastPayload', () => {
  it('toasts a message that just arrived, stamped with when it was sent', () => {
    const toast = messageToastPayload(message(), sentAt + 30_000);
    expect(toast).toEqual({
      id: 'msg-m1',
      type: 'announcement',
      title: 'Laura Lee',
      body: expect.stringContaining('Complete payment to claim it.'),
      priority: 'normal',
      timestamp: sentAt,
    });
    expect(toast?.body).not.toMatch(/https?:/);
  });

  it('does not replay an old unread message as new', () => {
    const sixteenDaysLater = sentAt + 16 * 24 * 60 * 60 * 1000;
    expect(messageToastPayload(message(), sixteenDaysLater)).toBeNull();
    expect(messageToastPayload(message(), sentAt + MESSAGE_TOAST_MAX_AGE_MS + 1)).toBeNull();
  });

  it('never stamps a toast later than now when the device clock runs behind', () => {
    expect(messageToastPayload(message(), sentAt - 5_000)?.timestamp).toBe(sentAt - 5_000);
  });

  it('does not toast a message whose send time cannot be read', () => {
    expect(messageToastPayload(message({ created_at: 'not a date' }), sentAt)).toBeNull();
  });
});
