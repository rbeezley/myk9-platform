import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { AccountMenu } from '@/components/layout/AccountMenu';
import { UserRole } from '@/types/auth-types';
import { WHATS_NEW_ENTRIES, type WhatsNewEntry } from '../entries';
import { newEntryIds, visibleEntries } from '../listModel';
import { markSeen, parseSeenIds, readSeenSnapshot } from '../seenEntries';
import WhatsNewPage from '../WhatsNewPage';

const auth = vi.hoisted(() => ({ roles: [] as string[] }));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'test-user', email: 'test@example.com' },
    hasRole: (role: string) => auth.roles.includes(role),
    getUserRoles: () => auth.roles,
    signOut: vi.fn(),
  }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useNetworkStatus: () => ({ isOnline: true }) }));
vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => ({ status: 'synced', queueSize: 0, refusedCount: 0 }),
}));
vi.mock('@/hooks/useTheme', () => ({ useTheme: () => ({ theme: 'light', toggleTheme: vi.fn() }) }));
vi.mock('@/hooks/useProfileForm', () => ({ useCurrentUserPerson: () => ({ data: null }) }));

const entry = (id: string, date: string): WhatsNewEntry => ({
  id,
  date,
  audience: 'exhibitor',
  title: id,
  body: id,
});

beforeEach(() => {
  auth.roles = [];
  window.localStorage.removeItem('myk9-whats-new-seen');
});

describe("What's new list", () => {
  it('gives every entry its own id and a real date', () => {
    const ids = WHATS_NEW_ENTRIES.map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const item of WHATS_NEW_ENTRIES) {
      expect(new Date(`${item.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(item.date);
    }
  });

  it('marks only the last week New on a first visit, then only unseen entries', () => {
    const list = [entry('a', '2026-12-20'), entry('b', '2026-12-01')];
    expect([...newEntryIds(list, null)]).toEqual(['a']);
    expect([...newEntryIds(list, new Set(['a']))]).toEqual(['b']);
  });

  it('holds old entries back, newest first, unless they are unseen or asked for', () => {
    const list = [
      entry('old', '2026-09-01'),
      entry('mid', '2026-12-10'),
      entry('new', '2026-12-20'),
    ];
    expect(visibleEntries(list, new Set(), false).map(item => item.id)).toEqual(['new', 'mid']);
    expect(visibleEntries(list, new Set(['old']), false)).toHaveLength(3);
    expect(visibleEntries(list, new Set(), true)).toHaveLength(3);
  });
});

describe("What's new page", () => {
  it('groups by role, counts new entries, and records the visit', () => {
    render(<WhatsNewPage />);

    expect(screen.getByText(/Updates marked New were added/)).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 2 }).map(node => node.textContent)).toEqual([
      'For secretaries',
      'For exhibitors',
      'For judges and stewards',
    ]);
    const jump = screen.getByRole('navigation', { name: 'Jump to a role' });
    expect(within(jump).getByRole('link', { name: /^Secretaries \(\d+ new\)$/ })).toBeVisible();
    expect(screen.getAllByText('New').length).toBeGreaterThan(0);
    expect(parseSeenIds(readSeenSnapshot())?.size).toBe(WHATS_NEW_ENTRIES.length);
  });

  it.each([
    [[], ['secretaries', 'exhibitors', 'judges']],
    [[UserRole.EXHIBITOR], ['exhibitors', 'secretaries', 'judges']],
    [
      [UserRole.SECRETARY, UserRole.EXHIBITOR],
      ['secretaries', 'exhibitors', 'judges'],
    ],
    [
      [UserRole.EXHIBITOR, UserRole.JUDGE],
      ['judges', 'secretaries', 'exhibitors'],
    ],
    [
      [UserRole.EXHIBITOR, UserRole.STEWARD],
      ['judges', 'secretaries', 'exhibitors'],
    ],
    // A club admin has no section of their own, so the next role decides.
    [
      [UserRole.CLUB_ADMIN, UserRole.EXHIBITOR],
      ['exhibitors', 'secretaries', 'judges'],
    ],
  ])('puts the section for %j first', (roles, order) => {
    auth.roles = roles;
    render(<WhatsNewPage />);

    const heading: Record<string, string> = {
      secretaries: 'For secretaries',
      exhibitors: 'For exhibitors',
      judges: 'For judges and stewards',
    };
    expect(screen.getAllByRole('heading', { level: 2 }).map(node => node.textContent)).toEqual(
      order.map(key => heading[key])
    );
    const jump = screen.getByRole('navigation', { name: 'Jump to a role' });
    expect(
      within(jump)
        .getAllByRole('link')
        .map(link => link.getAttribute('href'))
    ).toEqual(
      order.map(key => `#whats-new-${key === 'secretaries' ? 'secretary' : key.slice(0, -1)}`)
    );
  });

  it('offers secretary links only to people who can open them', () => {
    const { unmount } = render(<WhatsNewPage />);
    expect(screen.queryByRole('link', { name: 'Open your shows' })).not.toBeInTheDocument();
    unmount();

    auth.roles = [UserRole.SECRETARY];
    render(<WhatsNewPage />);
    expect(screen.getAllByRole('link', { name: 'Open your shows' }).length).toBeGreaterThan(0);
  });

  it('shows no New labels once everything has been seen', () => {
    markSeen(WHATS_NEW_ENTRIES.map(item => item.id));
    render(<WhatsNewPage />);
    expect(screen.queryByText('New')).not.toBeInTheDocument();
  });
});

describe("What's new dot on the account menu", () => {
  it('shows until the page has been opened, and links to it from the menu', async () => {
    const { user } = render(<AccountMenu variant="header" />);
    expect(await screen.findByTestId('whats-new-dot')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Account menu/ }));
    expect(await screen.findByRole('menuitem', { name: /What's new/ })).toHaveAttribute(
      'href',
      '/whats-new'
    );
  });

  it('clears the dot as soon as the entries are recorded', async () => {
    render(<AccountMenu variant="header" />);
    await screen.findByTestId('whats-new-dot');

    markSeen(WHATS_NEW_ENTRIES.map(item => item.id));

    await vi.waitFor(() => expect(screen.queryByTestId('whats-new-dot')).not.toBeInTheDocument());
  });
});
