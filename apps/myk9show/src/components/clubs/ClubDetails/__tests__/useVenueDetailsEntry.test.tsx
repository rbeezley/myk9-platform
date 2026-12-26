import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useVenueDetailsEntry } from '../useVenueDetailsEntry';

const wrapper = ({ children }: { children: ReactNode }) => (
  <MemoryRouter initialEntries={['/clubs/club-1?edit=venues&tab=about']}>{children}</MemoryRouter>
);

function renderEntry(initial: { canEditClub: boolean; rolesLoading: boolean }) {
  const openEditPanel = vi.fn();
  const view = renderHook(
    (props: typeof initial) => ({
      entry: useVenueDetailsEntry({ ...props, openEditPanel }),
      search: useLocation().search,
    }),
    { wrapper, initialProps: initial }
  );
  return { ...view, openEditPanel };
}

describe('useVenueDetailsEntry', () => {
  it('waits for roles, then opens the venues once and drops only its own param', () => {
    const view = renderEntry({ canEditClub: false, rolesLoading: true });
    expect(view.openEditPanel).not.toHaveBeenCalled();
    expect(view.result.current.search).toContain('edit=venues');

    view.rerender({ canEditClub: true, rolesLoading: false });

    expect(view.openEditPanel).toHaveBeenCalledTimes(1);
    expect(view.result.current.entry.openOnVenues).toBe(true);
    expect(view.result.current.search).toBe('?tab=about');
  });

  it('opens the whole panel normally from Edit club afterward', () => {
    const view = renderEntry({ canEditClub: true, rolesLoading: false });
    act(() => view.result.current.entry.openEdit());
    expect(view.result.current.entry.openOnVenues).toBe(false);
    expect(view.openEditPanel).toHaveBeenCalledTimes(2);
  });

  it('opens nothing for someone who cannot edit the club', () => {
    const view = renderEntry({ canEditClub: false, rolesLoading: false });
    expect(view.openEditPanel).not.toHaveBeenCalled();
    expect(view.result.current.entry.openOnVenues).toBe(false);
    expect(view.result.current.search).toBe('?tab=about');
  });
});
