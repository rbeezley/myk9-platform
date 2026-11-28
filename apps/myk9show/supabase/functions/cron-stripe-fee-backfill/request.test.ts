// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseBackfillRequest } from './request';

const NOW = new Date('2026-11-29T03:00:00Z');
const secrets = { cronSecret: 'cron-secret', serviceRoleKey: 'service-key' };

function req(opts: { secret?: string; bearer?: string; body?: string; method?: string }) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.secret) headers['x-function-secret'] = opts.secret;
  if (opts.bearer) headers.Authorization = `Bearer ${opts.bearer}`;
  return new Request('https://fn.test/cron-stripe-fee-backfill', {
    method: opts.method ?? 'POST',
    headers,
    body: opts.method === 'GET' ? undefined : (opts.body ?? '{}'),
  });
}

describe('parseBackfillRequest', () => {
  it('refuses a call without the function secret', async () => {
    expect(await parseBackfillRequest(req({ secret: 'wrong' }), secrets, NOW)).toMatchObject({
      ok: false,
      status: 403,
    });
    expect(await parseBackfillRequest(req({}), secrets, NOW)).toMatchObject({ status: 403 });
  });

  it('refuses anything but POST', async () => {
    expect(
      await parseBackfillRequest(req({ secret: 'cron-secret', method: 'GET' }), secrets, NOW)
    ).toMatchObject({ status: 405 });
  });

  it('the nightly call (no body) reads the last 30 days', async () => {
    expect(
      await parseBackfillRequest(req({ secret: 'cron-secret', body: '' }), secrets, NOW)
    ).toEqual({ ok: true, sinceIso: '2026-10-30T03:00:00.000Z' });
  });

  it('a hand run with the service-role key may pass an earlier since', async () => {
    expect(
      await parseBackfillRequest(
        req({ secret: 'cron-secret', bearer: 'service-key', body: '{"since":"2026-10-01"}' }),
        secrets,
        NOW
      )
    ).toEqual({ ok: true, sinceIso: '2026-10-01T00:00:00.000Z' });
  });

  it('refuses since without the service-role key', async () => {
    expect(
      await parseBackfillRequest(
        req({ secret: 'cron-secret', bearer: 'anon-key', body: '{"since":"2026-10-01"}' }),
        secrets,
        NOW
      )
    ).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses a since that is not a past date', async () => {
    for (const since of ['"soon"', '"2027-01-01"', '42']) {
      expect(
        await parseBackfillRequest(
          req({ secret: 'cron-secret', bearer: 'service-key', body: `{"since":${since}}` }),
          secrets,
          NOW
        )
      ).toMatchObject({ ok: false, status: 400 });
    }
  });
});
