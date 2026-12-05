import { describe, expect, it, vi } from 'vitest';

import { HttpError } from './http/responses';
import { assertShowStaff, SHOW_STAFF_PREDICATE } from './showStaffAuthz';
import { showRuleClient } from './testing/showStaffRule';

const refusals = { forbidden: 'Forbidden: nope', checkFailed: 'Could not check' };

describe('assertShowStaff (MYK9-2633)', () => {
  it('asks can_manage_show about the given show', async () => {
    const client = showRuleClient(true);
    await assertShowStaff(client, 'show-1', refusals);
    expect(SHOW_STAFF_PREDICATE).toBe('can_manage_show');
    expect(client.calls).toEqual([{ fn: 'can_manage_show', args: { check_show_id: 'show-1' } }]);
  });

  it('refuses with 403 when the rule says no', async () => {
    const result = assertShowStaff(showRuleClient(false), 'show-1', refusals);
    await expect(result).rejects.toBeInstanceOf(HttpError);
    await expect(result).rejects.toMatchObject({ status: 403, message: 'Forbidden: nope' });
  });

  it('refuses anything but a literal true (a null answer is a no)', async () => {
    const client = { rpc: vi.fn(async () => ({ data: null, error: null })) };
    await expect(assertShowStaff(client, 'show-1', refusals)).rejects.toMatchObject({
      status: 403,
    });
  });

  it('fails closed with 500 when the check itself errors', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      assertShowStaff(showRuleClient({ error: { message: 'boom' } }), 'show-1', refusals)
    ).rejects.toMatchObject({ status: 500, message: 'Could not check' });
    spy.mockRestore();
  });
});
