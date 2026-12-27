import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ shows: [] as { id: string; maxTotalEntries?: number }[] }));
vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: typeof store) => unknown) => select(store),
}));

import { ShowEntryLimitLine } from '../ShowEntryLimitLine';

const renderLine = () =>
  render(
    <MemoryRouter>
      <ShowEntryLimitLine showId="s1" />
    </MemoryRouter>
  );

const EDIT_HREF = '/shows/s1?edit=true&editTab=fees&editFocus=show-entry-limit';

describe('ShowEntryLimitLine (MYK9-3654)', () => {
  beforeEach(() => {
    store.shows = [];
  });

  it('states the limit and links to the field', () => {
    store.shows = [{ id: 's1', maxTotalEntries: 125 }];
    renderLine();
    expect(screen.getByText('125 entries')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change the show limit' })).toHaveAttribute(
      'href',
      EDIT_HREF
    );
  });

  it('offers to set one when the show has none', () => {
    store.shows = [{ id: 's1' }];
    renderLine();
    expect(screen.getByText('none')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Set a show limit' })).toHaveAttribute(
      'href',
      EDIT_HREF
    );
  });

  it('says nothing about a show that is not loaded', () => {
    renderLine();
    expect(screen.queryByTestId('show-entry-limit-line')).not.toBeInTheDocument();
  });
});
