import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import {
  parseReportFavorites,
  reportFavoritesKey,
  useReportFavorites,
} from '../useReportFavorites';

const toastError = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: { error: toastError } }));

afterEach(() => {
  window.localStorage.clear();
  toastError.mockClear();
});

describe('useReportFavorites (MYK9-3251)', () => {
  it('keeps favorites per signed-in user on this device, report ids only', () => {
    const { result } = renderHook(() => useReportFavorites('user-a'));
    act(() => result.current.toggle('scoresheet'));
    act(() => result.current.toggle('ribbon-counts'));

    expect([...result.current.ids]).toEqual(['scoresheet', 'ribbon-counts']);
    expect(JSON.parse(window.localStorage.getItem(reportFavoritesKey('user-a'))!)).toEqual([
      'scoresheet',
      'ribbon-counts',
    ]);
    const other = renderHook(() => useReportFavorites('user-b'));
    expect(other.result.current.ids.size).toBe(0);
  });

  it('removes a favorite on the second toggle', () => {
    const { result } = renderHook(() => useReportFavorites('user-a'));
    act(() => result.current.toggle('scoresheet'));
    act(() => result.current.toggle('scoresheet'));
    expect(result.current.ids.size).toBe(0);
  });

  it('updates every mounted reader at once', () => {
    const first = renderHook(() => useReportFavorites('user-a'));
    const second = renderHook(() => useReportFavorites('user-a'));
    act(() => first.result.current.toggle('show-flyer'));
    expect(second.result.current.ids.has('show-flyer')).toBe(true);
  });

  it('says so, and changes nothing, when the device refuses the write', () => {
    // Once only: the setup file's storage mock is shared, so it must not be restored or replaced.
    vi.mocked(window.localStorage.setItem).mockImplementationOnce(() => {
      throw new Error('QuotaExceededError');
    });
    const { result } = renderHook(() => useReportFavorites('user-a'));
    act(() => result.current.toggle('scoresheet'));
    expect(result.current.ids.size).toBe(0);
    expect(toastError).toHaveBeenCalledWith(
      'Could not save that favorite on this device. Nothing was changed.'
    );
  });

  it('reads a damaged or foreign value as no favorites, and drops duplicates', () => {
    expect(parseReportFavorites('not json')).toEqual([]);
    expect(parseReportFavorites('{"a":1}')).toEqual([]);
    expect(parseReportFavorites('["a", 3, "a", "b"]')).toEqual(['a', 'b']);
  });
});
