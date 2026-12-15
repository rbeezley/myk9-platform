import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { SavedSearchBar } from '@/components/shows/browse/SavedSearchBar';
import {
  applySavedSearch,
  parseSavedSearch,
  useSavedBrowseSearch,
  type SavedBrowseSearch,
} from '@/hooks/useSavedBrowseSearch';
import type { ShowFilters } from '@/hooks/useBrowseShowsFilters';

const BASE: ShowFilters = {
  search: '',
  discipline: 'all',
  entryStatus: 'all',
  month: 'all',
  club: 'all',
  radius: 'all',
  status: 'all',
};

describe('saved Find Shows search (MYK9-3112)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves only discipline, entry status, distance and month, and reloads them', () => {
    const { result, unmount } = renderHook(() => useSavedBrowseSearch());
    act(() =>
      result.current.save({
        ...BASE,
        search: 'spring',
        club: 'club-9',
        discipline: 'scent_work',
        radius: '100',
        month: '2027-03',
      })
    );
    const expected: SavedBrowseSearch = {
      discipline: 'scent_work',
      entryStatus: 'all',
      radius: '100',
      month: '2027-03',
    };
    expect(result.current.saved).toEqual(expected);
    unmount();
    expect(renderHook(() => useSavedBrowseSearch()).result.current.saved).toEqual(expected);
  });

  it('does not save an empty search, and forget clears it', () => {
    const { result } = renderHook(() => useSavedBrowseSearch());
    act(() => result.current.save(BASE));
    expect(result.current.saved).toBeNull();
    act(() => result.current.save({ ...BASE, entryStatus: 'open' }));
    expect(result.current.saved).not.toBeNull();
    act(() => result.current.forget());
    expect(result.current.saved).toBeNull();
    expect(localStorage.getItem('browse-shows-saved-search')).toBeNull();
  });

  it('drops values no chip can show', () => {
    expect(parseSavedSearch('not json')).toBeNull();
    expect(
      parseSavedSearch(
        JSON.stringify({ discipline: 'bogus', entryStatus: 'closed', radius: '7', month: 'soon' })
      )
    ).toEqual({ discipline: 'all', entryStatus: 'closed', radius: 'all', month: 'all' });
  });

  it('offers Use / Save / Forget according to what differs', async () => {
    const user = userEvent.setup();
    const saved: SavedBrowseSearch = {
      discipline: 'agility',
      entryStatus: 'open',
      radius: 'all',
      month: 'all',
    };
    let calls = '';
    const handlers = {
      onSave: () => (calls += 'save,'),
      onUseSaved: () => (calls += 'use,'),
      onForget: () => (calls += 'forget,'),
    };
    const { rerender } = render(
      <SavedSearchBar filters={BASE} hasLocation saved={null} {...handlers} />
    );
    expect(screen.queryByTestId('saved-search')).toBeNull();

    rerender(
      <SavedSearchBar
        filters={{ ...BASE, discipline: 'rally' }}
        hasLocation
        saved={null}
        {...handlers}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Save this search' }));

    rerender(<SavedSearchBar filters={BASE} hasLocation saved={saved} {...handlers} />);
    await user.click(screen.getByRole('button', { name: 'Use my saved search' }));
    await user.click(screen.getByRole('button', { name: 'Forget saved search' }));

    rerender(
      <SavedSearchBar
        filters={{ ...BASE, discipline: 'agility', entryStatus: 'open' }}
        hasLocation
        saved={saved}
        {...handlers}
      />
    );
    expect(screen.getByText('Showing your saved search')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Save|Replace/ })).toBeNull();
    expect(calls).toBe('save,use,forget,');
  });

  it('applying a saved search clears typed text and club', () => {
    const saved: SavedBrowseSearch = {
      discipline: 'agility',
      entryStatus: 'open',
      radius: 'all',
      month: 'all',
    };
    expect(applySavedSearch({ ...BASE, search: 'spring', club: 'club-9' }, saved)).toEqual({
      ...BASE,
      discipline: 'agility',
      entryStatus: 'open',
    });
  });

  it('is not "showing" the saved search while text or club still narrows it', () => {
    const saved: SavedBrowseSearch = { ...BASE, discipline: 'agility' };
    const handlers = { onSave: () => {}, onUseSaved: () => {}, onForget: () => {} };
    render(
      <SavedSearchBar
        filters={{ ...BASE, discipline: 'agility', search: 'spring' }}
        hasLocation
        saved={saved}
        {...handlers}
      />
    );
    expect(screen.queryByText('Showing your saved search')).toBeNull();
    expect(screen.getByRole('button', { name: 'Use my saved search' })).toBeInTheDocument();
  });

  it('ignores distance without a location and offers Replace when different', async () => {
    const handlers = { onSave: () => {}, onUseSaved: () => {}, onForget: () => {} };
    const saved: SavedBrowseSearch = { ...BASE, discipline: 'agility', radius: '100' };
    const { rerender } = render(
      <SavedSearchBar
        filters={{ ...BASE, discipline: 'agility', radius: '250' }}
        hasLocation={false}
        saved={saved}
        {...handlers}
      />
    );
    expect(screen.getByText('Showing your saved search')).toBeInTheDocument();
    rerender(
      <SavedSearchBar
        filters={{ ...BASE, radius: '250' }}
        hasLocation={false}
        saved={null}
        {...handlers}
      />
    );
    expect(screen.queryByTestId('saved-search')).toBeNull();
    rerender(
      <SavedSearchBar
        filters={{ ...BASE, discipline: 'rally' }}
        hasLocation
        saved={saved}
        {...handlers}
      />
    );
    expect(screen.getByRole('button', { name: 'Replace saved search' })).toBeInTheDocument();
  });
});
