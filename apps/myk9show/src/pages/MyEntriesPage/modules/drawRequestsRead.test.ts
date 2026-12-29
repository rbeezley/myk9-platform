import { beforeEach, describe, expect, it, vi } from 'vitest';

import { supabase } from '@/lib/supabase';

import { readDrawRequests } from './drawRequestsRead';

vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }));

const request = (id: string, classId: string) => ({
  id,
  status: 'requested',
  class_id: classId,
  dog_id: 'dog-1',
  waitlist_entry_id: null,
  draw_run_id: null,
});

const builder = (data: unknown[]) => {
  const result = { data, error: null };
  const chain = {
    select: () => chain,
    eq: () => chain,
    in: () => chain,
    order: () => chain,
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  return chain;
};

describe('readDrawRequests', () => {
  beforeEach(() => {
    vi.mocked(supabase.from).mockImplementation(
      table =>
        builder(
          String(table) === 'entry_draw_requests'
            ? [request('kept', 'class-live'), request('gone', 'class-deleted')]
            : []
        ) as never
    );
  });

  // MYK9-3724: a show's staff can read a deleted class's request (their draw checklist needs it),
  // so My Shows leaves their own out itself.
  it('leaves out a request on a deleted class, trial or show', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({ data: ['class-deleted'], error: null } as never);

    const lines = await readDrawRequests('exhibitor-1');

    expect(supabase.rpc).toHaveBeenCalledWith('my_deleted_request_class_ids');
    expect(lines.map(line => line.id)).toEqual(['kept']);
  });

  it('fails the read when the deleted classes cannot be checked', async () => {
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: null,
      error: new Error('offline'),
    } as never);

    await expect(readDrawRequests('exhibitor-1')).rejects.toThrow('offline');
  });
});
