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
  it('swaps a raw checkout address for a pointer to the message', () => {
    const text = messagePreviewText(OFFER, 400);
    expect(text).not.toMatch(/https?:|stripe|cs_test/);
    expect(text.endsWith('Complete payment to claim it (link in message)')).toBe(true);
  });

  it('leaves a message without an address exactly as written', () => {
    for (const body of [
      'See you at ring 2.',
      'Thanks ;)',
      'Call foo() now',
      'Hi\nSee you Saturday',
    ]) {
      expect(messagePreviewText(body)).toBe(body);
    }
  });

  it('keeps the words around an address, whatever wraps it', () => {
    expect(messagePreviewText('Premium (https://x.com/a) posted')).toBe(
      'Premium (link in message) posted'
    );
    expect(messagePreviewText('See https://en.wikipedia.org/wiki/Foo_(bar) for info')).toBe(
      'See (link in message) for info'
    );
    expect(messagePreviewText('Go to <https://x.com> or https://y.com')).toBe(
      'Go to (link in message) or (link in message)'
    );
    expect(messagePreviewText('https://a.com https://b.com')).toBe('(link in message)');
  });

  it('shortens a long preview at the limit without splitting a character', () => {
    const text = messagePreviewText('word '.repeat(60), 20);
    expect(Array.from(text).length).toBeLessThanOrEqual(20);
    expect(text.endsWith('…')).toBe(true);
    expect(messagePreviewText('ab\u{1F415}cd', 3)).toBe('ab…');
  });
});

describe('messageToastPayload', () => {
  it('toasts a message that just arrived, stamped with when it was sent', () => {
    const toast = messageToastPayload(message(), sentAt + 30_000);
    expect(toast).toEqual({
      id: 'msg-m1',
      type: 'announcement',
      title: 'Laura Lee',
      body: expect.stringContaining('Complete payment to claim it (link in message)'),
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
