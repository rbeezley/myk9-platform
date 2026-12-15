import { describe, expect, it, vi } from 'vitest';
import {
  decideCartWaivers,
  describeMissingWaivers,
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
          'Accept Facility and grounds rules for Biscuit; Facility and grounds rules for Pepper before paying. Go back to your entry, read the waiver and tick the box. Nobody has been charged.',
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

  it.each(['PGRST202', '42883'])(
    'allows, and says so, while the function is not deployed yet (%s)',
    async code => {
      const decision = await decideCartWaivers(
        read({ data: null, error: { code, message: 'function not found' } })
      );
      expect(decision.kind).toBe('allow');
      expect(decision.diagnostic).toContain(code);
    }
  );
});

describe('describeMissingWaivers', () => {
  it('never prints a blank name or title', () => {
    expect(describeMissingWaivers([{ dog_id: 'd', call_name: ' ', waiver_titles: null }])).toBe(
      'Accept the club waiver for your dog before paying. Go back to your entry, read the waiver and tick the box. Nobody has been charged.'
    );
  });
});
