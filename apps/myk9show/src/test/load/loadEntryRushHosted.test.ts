import { describe, expect, it } from 'vitest';
import {
  assertRushWebhookEndpoint,
  expectedRushDelivery,
  resolveRushDelivery,
  RUSH_WEBHOOK_PATH,
} from './loadEntryRushHosted';

const SUPABASE = 'https://abcdefghijklmnopqrst.supabase.co';
const URL_OK = `${SUPABASE}${RUSH_WEBHOOK_PATH}`;
const endpoint = (
  url: string,
  status = 'enabled',
  enabled_events = ['checkout.session.completed']
) => ({
  url,
  status,
  enabled_events,
});

describe('rush webhook delivery', () => {
  it('is decided by the target', () => {
    expect(expectedRushDelivery(false)).toBe('runner');
    expect(expectedRushDelivery(true)).toBe('stripe');
    expect(resolveRushDelivery(undefined, true)).toBe('stripe');
    expect(resolveRushDelivery('', false)).toBe('runner');
    expect(resolveRushDelivery('runner', false)).toBe('runner');
  });

  it('refuses a delivery that does not match the target', () => {
    expect(() => resolveRushDelivery('runner', true)).toThrow(/"stripe" for a hosted/);
    expect(() => resolveRushDelivery('stripe', false)).toThrow(/"runner" for a local/);
    expect(() => resolveRushDelivery('email', false)).toThrow();
  });
});

describe('rush webhook endpoint guard (hosted)', () => {
  it('accepts exactly one enabled endpoint that is the hosted project webhook', () => {
    expect(() =>
      assertRushWebhookEndpoint(
        {
          data: [endpoint(URL_OK), endpoint('https://other.example.com/x', 'disabled')],
          has_more: false,
        },
        SUPABASE
      )
    ).not.toThrow();
    expect(() =>
      assertRushWebhookEndpoint(
        { data: [endpoint(URL_OK, 'enabled', ['*'])], has_more: false },
        SUPABASE
      )
    ).not.toThrow();
  });

  it('refuses none, two, the wrong URL, another project, a missing event and a long list', () => {
    const refuse = (page: Parameters<typeof assertRushWebhookEndpoint>[0], pattern: RegExp) =>
      expect(() => assertRushWebhookEndpoint(page, SUPABASE)).toThrow(pattern);
    refuse({ data: [], has_more: false }, /exactly one.*has 0/);
    refuse({ data: [endpoint(URL_OK), endpoint(URL_OK)], has_more: false }, /has 2/);
    refuse(
      {
        data: [endpoint('https://zzzzzzzzzzzzzzzzzzzz.supabase.co' + RUSH_WEBHOOK_PATH)],
        has_more: false,
      },
      /is not/
    );
    refuse({ data: [endpoint(URL_OK + '/')], has_more: false }, /is not/);
    refuse(
      { data: [endpoint(URL_OK, 'enabled', ['charge.refunded'])], has_more: false },
      /checkout.session.completed/
    );
    refuse({ data: [endpoint(URL_OK)], has_more: true }, /too many/);
  });
});
