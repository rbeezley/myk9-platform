import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { RoleSidebar } from '../RoleSidebar';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';
import { UserRole } from '@/types/auth-types';

describe('RoleSidebar', () => {
  it('gives every rail link a visible label that is its accessible name', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);

    render(<RoleSidebar config={config} variant="rail" />, {
      initialRoute: '/secretary/dashboard',
    });

    for (const link of screen.getAllByRole('link')) {
      const name = link.getAttribute('aria-label') ?? '';
      expect(name.startsWith(link.textContent ?? '\u0000')).toBe(true);
      expect(link).not.toHaveAttribute('title');
    }

    const home = screen.getByRole('link', { name: 'Home' });
    expect(home).toHaveTextContent(/^Home$/);
    expect(home).toHaveAttribute('href', '/secretary/dashboard');
    for (const [name, href] of [
      ['Shows', '/shows'],
      ['Dogs', '/dogs'],
      ['People', '/people'],
      ['Clubs', '/clubs'],
    ]) {
      expect(screen.getByRole('link', { name })).toHaveAttribute('href', href);
    }
  });

  it('labels the secretary dashboard Home in the mobile drawer too', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);

    render(<RoleSidebar config={config} />, { initialRoute: '/secretary/dashboard' });

    expect(screen.getByRole('link', { name: 'Home' })).toHaveTextContent('Home');
  });

  it.each([
    ['/dogs/dog-1', 'Dogs'],
    ['/people/person-1', 'People'],
    ['/clubs/club-9', 'Clubs'],
    ['/classes/class-1', 'Shows'],
    ['/trials/trial-1', 'Shows'],
  ])('lights %s under %s', (route, name) => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);

    render(<RoleSidebar config={config} variant="rail" />, { initialRoute: route });

    expect(screen.getByRole('link', { name })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps expanded link names concise and renders descriptions in full', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);

    render(<RoleSidebar config={config} />, { initialRoute: '/exhibitor/dashboard' });

    const myShowsLink = screen.getByRole('link', { name: 'My Shows' });
    expect(myShowsLink).toBeInTheDocument();
    const description = screen.getByText('Your entries, dogs, and upcoming shows');
    expect(description).not.toHaveClass('line-clamp-1');
    expect(description).not.toHaveClass('line-clamp-2');
  });

  it('identifies only the current navigation link', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);

    render(<RoleSidebar config={config} />, { initialRoute: '/admin/dashboard' });

    expect(screen.getByRole('link', { name: /Dashboard/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /System Health/ })).not.toHaveAttribute('aria-current');
  });

  it('identifies one current link for a club admin with club context', () => {
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN], {
      clubId: 'club-1',
      clubName: 'Heartland Club',
    });

    render(<RoleSidebar config={config} />, { initialRoute: '/club-admin/members' });

    const currentLinks = screen
      .getAllByRole('link')
      .filter(link => link.getAttribute('aria-current') === 'page');
    expect(currentLinks).toHaveLength(1);
    expect(currentLinks[0]).toHaveTextContent('Members');
  });

  it('identifies the filtered club shows link instead of generic Shows', () => {
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN], {
      clubId: 'club-1',
      clubName: 'Heartland Club',
    });

    render(<RoleSidebar config={config} />, { initialRoute: '/shows?club=club-1' });

    expect(screen.getByRole('link', { name: /Our Shows/ })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: /^Shows$/ })).not.toHaveAttribute('aria-current');
  });

  it('does not mark a filtered listing current on a show detail route', () => {
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN], {
      clubId: 'club-1',
      clubName: 'Heartland Club',
    });

    render(<RoleSidebar config={config} />, { initialRoute: '/shows/show-1' });

    expect(screen.getByRole('link', { name: /Our Shows/ })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: /^Shows$/ })).toHaveAttribute('aria-current', 'page');
  });

  it('keeps every expanded navigation target at least 44 pixels tall', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);

    render(<RoleSidebar config={config} />, { initialRoute: '/admin/dashboard' });

    expect(screen.getByRole('link', { name: /Dashboard/ })).toHaveClass('min-h-11');
  });

  it('keeps Shows lit for a judge on a show opened from it (MYK9-3561)', () => {
    const config = buildUnifiedSidebarConfig([UserRole.JUDGE]);

    render(<RoleSidebar config={config} variant="rail" />, { initialRoute: '/shows/abc' });

    expect(screen.getByRole('link', { name: 'Shows' })).toHaveAttribute('aria-current', 'page');
  });
  it("leaves Clubs dark on a club admin's own club pages, which belong to My Club", () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.CLUB_ADMIN], {
      clubId: 'club-1',
      clubName: 'Heartland Club',
    });

    render(<RoleSidebar config={config} variant="rail" />, { initialRoute: '/clubs/club-1' });

    expect(screen.getByRole('link', { name: 'My Club' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Clubs' })).not.toHaveAttribute('aria-current');
  });
});
