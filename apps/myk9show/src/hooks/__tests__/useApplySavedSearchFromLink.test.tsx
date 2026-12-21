import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  SAVED_SEARCH_LINK,
  useApplySavedSearchFromLink,
  type SavedBrowseSearch,
} from '@/hooks/useSavedBrowseSearch';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';

const SAVED: SavedBrowseSearch = {
  discipline: 'all',
  entryStatus: 'open',
  radius: 'all',
  month: 'all',
};

const BASE: ShowFilters = {
  search: 'typed',
  discipline: 'all',
  entryStatus: 'all',
  month: 'all',
  club: 'all',
  radius: 'all',
  status: 'all',
};

function run(path: string, saved: SavedBrowseSearch | null) {
  const setFilters = vi.fn();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
  );
  const { result } = renderHook(
    () => {
      useApplySavedSearchFromLink(saved, setFilters);
      return useLocation();
    },
    { wrapper }
  );
  return { setFilters, location: result.current };
}

describe('useApplySavedSearchFromLink (MYK9-3294)', () => {
  it('applies the saved search once from the My Shows link and drops the parameter', () => {
    const { setFilters, location } = run(SAVED_SEARCH_LINK, SAVED);
    expect(setFilters).toHaveBeenCalledTimes(1);
    const update = setFilters.mock.calls[0][0] as (prev: ShowFilters) => ShowFilters;
    expect(update(BASE)).toEqual({ ...BASE, search: '', entryStatus: 'open' });
    expect(location.search).toBe('');
  });

  it('does nothing without the link, or without a saved search', () => {
    expect(run('/shows', SAVED).setFilters).not.toHaveBeenCalled();
    const { setFilters, location } = run(SAVED_SEARCH_LINK, null);
    expect(setFilters).not.toHaveBeenCalled();
    expect(location.search).toBe('');
  });
});
