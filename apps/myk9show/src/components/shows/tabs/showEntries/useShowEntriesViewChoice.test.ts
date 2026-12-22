import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useShowEntriesViewChoice } from './useShowEntriesViewChoice';

describe('useShowEntriesViewChoice', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('starts by dog before the show and by day on a day the exhibitor runs', () => {
    expect(renderHook(() => useShowEntriesViewChoice('a', false)).result.current[0]).toBe('dog');
    expect(renderHook(() => useShowEntriesViewChoice('a', true)).result.current[0]).toBe('day');
  });

  it('keeps the exhibitor’s choice for that show only', () => {
    const first = renderHook(() => useShowEntriesViewChoice('a', true));
    act(() => first.result.current[1]('dog'));

    expect(first.result.current[0]).toBe('dog');
    expect(renderHook(() => useShowEntriesViewChoice('a', true)).result.current[0]).toBe('dog');
    expect(renderHook(() => useShowEntriesViewChoice('b', true)).result.current[0]).toBe('day');
  });
});
