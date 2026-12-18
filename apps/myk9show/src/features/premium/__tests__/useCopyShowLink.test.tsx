import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useCopyShowLink } from '../useCopyShowLink';

vi.mock('@/lib/notifications', () => ({ notifications: { success: vi.fn(), error: vi.fn() } }));

describe('useCopyShowLink', () => {
  it('reports blocked when the device refuses every way to copy (S10)', async () => {
    Object.assign(navigator, {
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
    });
    document.execCommand = vi.fn().mockReturnValue(false);
    const { result } = renderHook(() => useCopyShowLink('show-1'));
    await act(async () => {
      await result.current.copy();
    });
    expect(result.current.blocked).toBe(true);
    expect(result.current.copied).toBe(false);
    expect(result.current.url).toContain('/shows/show-1');
  });

  it('is not blocked when the copy works', async () => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    const { result } = renderHook(() => useCopyShowLink('show-1'));
    await act(async () => {
      await result.current.copy();
    });
    expect(result.current.blocked).toBe(false);
    expect(result.current.copied).toBe(true);
  });
});
