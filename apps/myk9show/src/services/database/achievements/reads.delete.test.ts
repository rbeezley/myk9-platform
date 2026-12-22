import { describe, it, expect, vi } from 'vitest';
import { deleteAchievement } from './reads';

const select = vi.hoisted(() => vi.fn());
vi.mock('../supabaseClient', () => ({
  supabase: { from: () => ({ delete: () => ({ eq: () => ({ select }) }) }) },
}));

describe('deleteAchievement', () => {
  // RLS refuses a delete by matching no rows, with no error.
  it('fails when no row was deleted', async () => {
    select.mockResolvedValue({ data: [], error: null });
    await expect(deleteAchievement('a1')).rejects.toThrow('nothing was deleted');
  });

  it('succeeds when the row comes back', async () => {
    select.mockResolvedValue({ data: [{ id: 'a1' }], error: null });
    await expect(deleteAchievement('a1')).resolves.toBeUndefined();
    expect(select).toHaveBeenCalledWith('id');
  });
});
