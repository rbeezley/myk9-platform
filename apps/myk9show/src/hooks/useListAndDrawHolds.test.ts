import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { supabase } from '@/lib/supabase';
import { useListAndDrawHolds } from './useListAndDrawHolds';

vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn() } }));

const rows: Record<string, { dog_id: string; class_id: string }[]> = {
  waitlist_entries: [{ dog_id: 'rex', class_id: 'open' }],
  entry_draw_requests: [{ dog_id: 'rex', class_id: 'novice' }],
};

const reads: unknown[][] = [];

function answer(error: Error | null) {
  vi.mocked(supabase.from).mockImplementation((table: string) => {
    const filter = (...args: unknown[]) => {
      reads.push([table, ...args]);
      return Object.assign(Promise.resolve({ data: rows[table], error }), {
        in: filter,
        eq: filter,
      });
    };
    return { select: () => ({ in: filter }) } as never;
  });
}

describe('useListAndDrawHolds (MYK9-3686)', () => {
  beforeEach(() => {
    reads.length = 0;
  });

  it('reports waiting, offered and requested classes of the picked dogs', async () => {
    answer(null);
    const { result } = renderHook(() => useListAndDrawHolds(['rex']));
    await waitFor(() => expect(result.current('rex', 'open')).toBe(true));
    expect(result.current('rex', 'novice')).toBe(true);
    expect(result.current('rex', 'other')).toBe(false);
    expect(reads).toContainEqual(['waitlist_entries', 'status', ['waiting', 'offered']]);
    expect(reads).toContainEqual(['entry_draw_requests', 'status', 'requested']);
  });

  it('reports nothing when the read fails, leaving the server to decide', async () => {
    answer(new Error('offline'));
    const { result } = renderHook(() => useListAndDrawHolds(['rex']));
    await waitFor(() => expect(reads).toHaveLength(4));
    expect(result.current('rex', 'open')).toBe(false);
  });
});
