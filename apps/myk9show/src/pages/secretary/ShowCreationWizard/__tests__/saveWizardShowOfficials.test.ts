/**
 * MYK9-3571: Add Trials on an existing show must REPLACE a changed Chair or Secretary. Granting
 * alone left two holders, and the AKC and UKC trial reports could print the old one.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveWizardShowOfficials } from '../saveWizardShowOfficials';
import { useWizardStore } from '@/store/wizardStore';

const rpc = vi.hoisted(() => vi.fn());
const warning = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));
vi.mock('@/lib/notifications', () => ({ notifications: { warning } }));

const row = (user_id: string, role: string) => ({
  user_id,
  role,
  first_name: user_id,
  last_name: 'Person',
  email: null,
});
let holders: ReturnType<typeof row>[] = [];

const save = (chairman: string[], secretary: string[], isOnline = true) =>
  saveWizardShowOfficials({
    showId: 'show-1',
    isEdit: true,
    officials: { chairman, secretary, steward: [] },
    isOnline,
  });
const writes = () => rpc.mock.calls.filter(([name]) => name !== 'get_show_officials');

beforeEach(() => {
  holders = [row('old-chair', 'chairman'), row('sec', 'secretary')];
  warning.mockReset();
  rpc.mockReset().mockImplementation(async (name: string) => ({
    data: name === 'get_show_officials' ? holders : null,
    error: null,
  }));
  useWizardStore.setState({
    editBaselineOfficials: { chairman: ['old-chair'], secretary: ['sec'] },
  });
});

describe('saveWizardShowOfficials on an existing show', () => {
  it('grants the new Chair and revokes the previous one', async () => {
    await expect(save(['new-chair'], ['sec'])).resolves.toBe(true);

    expect(writes()).toEqual([
      [
        'grant_show_official',
        { p_person_id: 'new-chair', p_role_name: 'chairman', p_show_id: 'show-1' },
      ],
      [
        'revoke_show_official',
        { p_person_id: 'old-chair', p_role_name: 'chairman', p_show_id: 'show-1' },
      ],
    ]);
    expect(warning).not.toHaveBeenCalled();
  });

  it('writes nothing when neither pick changed, so another tab’s change is not undone', async () => {
    holders = [row('someone-else', 'chairman'), row('sec', 'secretary')];

    await expect(save(['old-chair'], ['sec'])).resolves.toBe(true);

    expect(writes()).toEqual([]);
  });

  it('says so, and returns false, when the previous Chair could not be removed', async () => {
    rpc.mockImplementation(async (name: string) => ({
      data: name === 'get_show_officials' ? holders : null,
      error: name === 'revoke_show_official' ? { message: 'denied' } : null,
    }));

    await expect(save(['new-chair'], ['sec'])).resolves.toBe(false);

    expect(warning).toHaveBeenCalledWith(expect.stringContaining('is still listed'));
  });

  it('writes nothing offline and counts only the changed roles', async () => {
    await save(['new-chair'], ['sec'], false);

    expect(rpc).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('1 official assignment '));
  });
});
