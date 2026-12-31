import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { UserRole } from '@/types/auth-types';
import { RoleSidebar } from '../RoleSidebar';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';
import { directoryItemsForRoles } from '../directoryItems';

function renderRail(initialRoute: string, roles: UserRole[] = [UserRole.EXHIBITOR]) {
  const config = buildUnifiedSidebarConfig(roles);
  return render(<RoleSidebar config={config} variant="rail" />, { initialRoute });
}

const myShows = () => screen.getByRole('link', { name: 'My Shows' });
const myDogs = () => screen.getByRole('link', { name: 'My Dogs' });

// Owner decision 2026-10-27 (MYK9-1287): an exhibitor-only account has My Shows and My Dogs as two
// plain rail items. It replaced the MYK9-1245 single "My Shows" item with a remembered tab.
// Find Shows joined them on 2026-12-31 (MYK9-3875).
describe('exhibitor-only rail (MYK9-1287)', () => {
  it('lists My Shows, My Dogs, Find Shows, My Payments and Ringside as separate items', () => {
    renderRail('/exhibitor/payments');

    expect(myShows()).toHaveAttribute('href', '/exhibitor/entries');
    expect(myDogs()).toHaveAttribute('href', '/dogs');
    expect(screen.getByRole('link', { name: 'Find Shows' })).toHaveAttribute('href', '/shows');
    expect(screen.getByRole('link', { name: 'My Payments' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Ringside/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Shows' })).not.toBeInTheDocument();
  });

  it.each(['/dogs', '/dogs/dog-1'])('highlights only My Dogs on %s', route => {
    renderRail(route);

    expect(myDogs()).toHaveAttribute('aria-current', 'page');
    expect(myShows()).not.toHaveAttribute('aria-current');
    expect(myShows()).toHaveAttribute('href', '/exhibitor/entries');
  });

  it('highlights only My Shows on /exhibitor/entries', () => {
    renderRail('/exhibitor/entries');

    expect(myShows()).toHaveAttribute('aria-current', 'page');
    expect(myDogs()).not.toHaveAttribute('aria-current');
  });

  it.each(['/shows', '/shows/show-1'])('highlights only Find Shows on %s', route => {
    renderRail(route);

    expect(screen.getByRole('link', { name: 'Find Shows' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(myShows()).not.toHaveAttribute('aria-current');
    expect(myDogs()).not.toHaveAttribute('aria-current');
  });

  it('highlights neither on My Payments', () => {
    renderRail('/exhibitor/payments');

    expect(myShows()).not.toHaveAttribute('aria-current');
    expect(myDogs()).not.toHaveAttribute('aria-current');
  });

  it('lists My Dogs as its own item in the mobile drawer', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    render(<RoleSidebar config={config} />, { initialRoute: '/dogs' });

    expect(myShows()).toHaveAttribute('href', '/exhibitor/entries');
    expect(myDogs()).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Find Shows' })).toHaveAttribute('href', '/shows');
  });

  it('gets no directory items', () => {
    expect(directoryItemsForRoles([UserRole.EXHIBITOR])).toEqual([]);
  });
});

describe('staff who also exhibit get the directory items', () => {
  it('shows Dogs, not My Shows or My Dogs, for secretary + exhibitor', () => {
    renderRail('/dogs', [UserRole.SECRETARY, UserRole.EXHIBITOR]);

    expect(screen.getByRole('link', { name: 'Dogs' })).toHaveAttribute('aria-current', 'page');
    expect(screen.queryByRole('link', { name: 'My Dogs' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'My Shows' })).not.toBeInTheDocument();
  });
});
