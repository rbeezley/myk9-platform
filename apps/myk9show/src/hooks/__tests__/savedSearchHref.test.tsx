import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { BROWSE_SHOW_FILTER_DEFAULTS, type ShowFilters } from '@/hooks/useBrowseShowsFilters';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { savedSearchHref, type SavedBrowseSearch } from '@/hooks/useSavedBrowseSearch';

const SAVED: SavedBrowseSearch = {
  discipline: 'all',
  entryStatus: 'open',
  radius: 'all',
  month: 'all',
};

/** What Find Shows' own URL filter hook reads from a link. */
function filtersAt(href: string): ShowFilters {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter initialEntries={[href]}>{children}</MemoryRouter>
  );
  return renderHook(() => useUrlFilters(BROWSE_SHOW_FILTER_DEFAULTS), { wrapper }).result
    .current[0];
}

describe('savedSearchHref (MYK9-3294)', () => {
  it('writes the saved search into the URL Find Shows reads its filters from', () => {
    const href = savedSearchHref(SAVED);
    expect(href).toBe('/shows?entryStatus=open');
    expect(filtersAt(href)).toEqual({ ...BROWSE_SHOW_FILTER_DEFAULTS, entryStatus: 'open' });
  });
});
