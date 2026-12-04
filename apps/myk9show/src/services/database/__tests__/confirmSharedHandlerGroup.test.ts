import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('../supabaseClient', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import { confirmSharedHandlerGroup } from '../showCloseNotes';

describe('confirmSharedHandlerGroup (MYK9-2704)', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('appends through the one atomic RPC and returns the whole list', async () => {
    rpc.mockResolvedValue({ data: ['sig-a', 'sig-b'], error: null });
    await expect(confirmSharedHandlerGroup('show-1', 'sig-b')).resolves.toEqual(['sig-a', 'sig-b']);
    expect(rpc).toHaveBeenCalledWith('confirm_shared_handler_group', {
      p_show_id: 'show-1',
      p_signature: 'sig-b',
    });
  });

  it('throws the database message when the save is refused', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } });
    await expect(confirmSharedHandlerGroup('show-1', 'sig')).rejects.toThrow('permission denied');
  });
});
