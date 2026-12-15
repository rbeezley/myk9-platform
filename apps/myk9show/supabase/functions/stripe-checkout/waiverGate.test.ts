import { describe, expect, it, vi } from 'vitest';
import {
  decideCartWaivers,
  describeMissingWaivers,
  refuseAfterRetiringSession,
  type WaiverRefusal,
  WAIVER_CHECK_FAILED_MESSAGE,
  WAIVER_REQUIRED_CODE,
  type CartWaiversRead,
} from './waiverGate';

const read = (result: Awaited<ReturnType<CartWaiversRead>>): CartWaiversRead =>
  vi.fn(async () => result);

describe('decideCartWaivers (MYK9-3064)', () => {
  it('allows a cart whose new lines are all covered', async () => {
    expect(await decideCartWaivers(read({ data: [], error: null }))).toEqual({ kind: 'allow' });
  });

  it('refuses with the waiver code and names each dog and waiver', async () => {
    const decision = await decideCartWaivers(
      read({
        data: [
          { dog_id: 'd1', call_name: 'Biscuit', waiver_titles: 'Facility and grounds rules' },
          { dog_id: 'd2', call_name: 'Pepper', waiver_titles: 'Facility and grounds rules' },
        ],
        error: null,
      })
    );
    expect(decision).toEqual({
      kind: 'refuse',
      status: 409,
      body: {
        code: WAIVER_REQUIRED_CODE,
        error:
          'Accept Facility and grounds rules for Biscuit; Facility and grounds rules for Pepper before paying. Go back to your entry, read the waivers and type your full name to sign. Nobody has been charged.',
      },
    });
  });

  it('fails closed when the check cannot be read', async () => {
    const decision = await decideCartWaivers(
      read({ data: null, error: { code: '57014', message: 'canceling statement' } })
    );
    expect(decision).toMatchObject({
      kind: 'refuse',
      status: 500,
      body: { error: WAIVER_CHECK_FAILED_MESSAGE },
    });
  });

  // Codex PR 5286 round 4: a missing function proves nothing about whether waivers apply.
  it.each(['PGRST202', '42883'])('refuses when the function is missing (%s)', async code => {
    const decision = await decideCartWaivers(
      read({ data: null, error: { code, message: 'function not found' } })
    );
    expect(decision).toMatchObject({ kind: 'refuse', status: 500 });
  });
});

describe('describeMissingWaivers', () => {
  it('never prints a blank name or title', () => {
    expect(describeMissingWaivers([{ dog_id: 'd', call_name: ' ', waiver_titles: null }])).toBe(
      'Accept the club waiver for your dog before paying. Go back to your entry, read the waivers and type your full name to sign. Nobody has been charged.'
    );
  });
});

describe('refuseAfterRetiringSession (Codex PR 5286)', () => {
  const refusal: WaiverRefusal = {
    kind: 'refuse',
    status: 409,
    body: { error: 'Accept Grounds rules for Biscuit before paying.', code: WAIVER_REQUIRED_CODE },
  };

  it('with no earlier Stripe page, refuses without touching Stripe', async () => {
    const release = vi.fn();
    const unlink = vi.fn();
    const out = await refuseAfterRetiringSession(refusal, null, { release, unlink });
    expect(out).toEqual({ status: 409, body: refusal.body, diagnostic: undefined });
    expect(release).not.toHaveBeenCalled();
    expect(unlink).not.toHaveBeenCalled();
  });

  it('expires the earlier page and clears the link before refusing', async () => {
    const calls: string[] = [];
    const out = await refuseAfterRetiringSession(refusal, 'cs_1', {
      release: async () => {
        calls.push('release');
        return { kind: 'released' };
      },
      unlink: async () => {
        calls.push('unlink');
        return { error: null };
      },
    });
    expect(calls).toEqual(['release', 'unlink']);
    expect(out.status).toBe(409);
    expect(out.body).toEqual(refusal.body);
  });

  it('a paid earlier page answers with its own refusal and keeps the link', async () => {
    const unlink = vi.fn();
    const out = await refuseAfterRetiringSession(refusal, 'cs_1', {
      release: async () => ({
        kind: 'blocked',
        status: 409,
        error: 'Your payment for this entry is already processing.',
        diagnostic: 'Checkout Session cs_1 is complete',
      }),
      unlink,
    });
    expect(out).toEqual({
      status: 409,
      body: { error: 'Your payment for this entry is already processing.' },
      diagnostic: 'Checkout Session cs_1 is complete',
    });
    expect(unlink).not.toHaveBeenCalled();
  });

  it('a failed unlink answers 503', async () => {
    const out = await refuseAfterRetiringSession(refusal, 'cs_1', {
      release: async () => ({ kind: 'released' }),
      unlink: async () => ({ error: { message: 'down' } }),
    });
    expect(out.status).toBe(503);
    expect(out.diagnostic).toContain('cs_1');
  });
});
