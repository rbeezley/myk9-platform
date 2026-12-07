import { describe, it, expect, vi } from 'vitest';
import {
  isScheduledRun,
  recordRunFinished,
  recordRunStarted,
  type RunRecordClient,
} from './payoutRunRecord';

const STARTED = '2026-12-07T02:00:01.123456+00:00';

function fakeClient(result: { data: unknown; error: { message: string } | null }) {
  const rpc = vi.fn().mockResolvedValue(result);
  return { client: { rpc } as RunRecordClient, rpc };
}

describe('isScheduledRun', () => {
  const req = (headers: Record<string, string>) =>
    new Request('https://example.test/cron-process-payouts', { method: 'POST', headers });

  it('is true only for the request nightly-show-payouts marks', () => {
    expect(isScheduledRun(req({ 'x-payout-trigger': 'schedule' }))).toBe(true);
    expect(isScheduledRun(req({}))).toBe(false);
    expect(isScheduledRun(req({ 'x-payout-trigger': 'manual' }))).toBe(false);
  });
});

describe('recordRunStarted', () => {
  it('returns the start the database stored', async () => {
    const { client, rpc } = fakeClient({ data: STARTED, error: null });
    await expect(recordRunStarted(client)).resolves.toBe(STARTED);
    expect(rpc).toHaveBeenCalledWith('record_payout_run_started');
  });

  it('returns null, without throwing, when the start cannot be recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { client } = fakeClient({ data: null, error: { message: 'boom' } });
    await expect(recordRunStarted(client)).resolves.toBeNull();
    const throwing = { rpc: vi.fn().mockRejectedValue(new Error('network')) } as RunRecordClient;
    await expect(recordRunStarted(throwing)).resolves.toBeNull();
  });
});

describe('recordRunFinished', () => {
  it('records a 2xx as ok with no reason, echoing the start', async () => {
    const { client, rpc } = fakeClient({ data: true, error: null });
    await recordRunFinished(client, STARTED, Response.json({ completed: 1 }));
    expect(rpc).toHaveBeenCalledWith('record_payout_run_finished', {
      p_started_at: STARTED,
      p_ok: true,
      p_detail: null,
    });
  });

  it('records a 500 as an error with the body reason', async () => {
    const { client, rpc } = fakeClient({ data: true, error: null });
    await recordRunFinished(
      client,
      STARTED,
      Response.json({ error: 'Stripe key mode unknown', failed: 0 }, { status: 500 })
    );
    expect(rpc).toHaveBeenCalledWith('record_payout_run_finished', {
      p_started_at: STARTED,
      p_ok: false,
      p_detail: 'Stripe key mode unknown',
    });
  });

  it('falls back to the status line when the error body is not JSON', async () => {
    const { client, rpc } = fakeClient({ data: true, error: null });
    await recordRunFinished(client, STARTED, new Response('oops', { status: 502 }));
    expect(rpc).toHaveBeenCalledWith('record_payout_run_finished', {
      p_started_at: STARTED,
      p_ok: false,
      p_detail: 'HTTP 502',
    });
  });

  it('records nothing when the start was not recorded', async () => {
    const { client, rpc } = fakeClient({ data: true, error: null });
    await recordRunFinished(client, null, Response.json({}));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does not throw when the finish cannot be recorded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const throwing = { rpc: vi.fn().mockRejectedValue(new Error('network')) } as RunRecordClient;
    await expect(recordRunFinished(throwing, STARTED, Response.json({}))).resolves.toBeUndefined();
  });
});
