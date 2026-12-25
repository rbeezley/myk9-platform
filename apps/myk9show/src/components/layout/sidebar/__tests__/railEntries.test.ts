import { describe, expect, it } from 'vitest';
import { Calendar } from 'lucide-react';
import { UserRole } from '@/types/auth-types';
import { showFactory } from '@/test/utils/factories';
import { buildRailEntries, railAccessibleName, railLabel } from '../railEntries';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';
import type { NavGroup } from '../types';

const CLUB = { clubId: 'club-1', clubName: 'Heartland Club' };

function railCount(roles: UserRole[]): number {
  const config = buildUnifiedSidebarConfig(roles, CLUB);
  return buildRailEntries(config.groups).length;
}

describe('buildRailEntries', () => {
  it('keeps one rail item per nav item for a group without a rail menu', () => {
    const groups: NavGroup[] = [
      {
        title: 'Browse',
        items: [
          { title: 'Shows', href: '/shows', icon: Calendar },
          { title: 'Dogs', href: '/dogs', icon: Calendar },
        ],
      },
    ];

    const entries = buildRailEntries(groups);

    expect(entries.map(e => e.kind)).toEqual(['item', 'item']);
    expect(entries.map(e => e.startsGroup)).toEqual([false, false]);
  });

  it('folds groups sharing a rail menu id into one item at the first position', () => {
    const menu = { id: 'admin', title: 'Admin', icon: Calendar };
    const groups: NavGroup[] = [
      { title: 'Admin', railMenu: menu, items: [{ title: 'Users', href: '/u', icon: Calendar }] },
      { title: 'Browse', items: [{ title: 'Shows', href: '/shows', icon: Calendar }] },
      {
        title: 'Resources',
        railMenu: menu,
        items: [{ title: 'Help', href: '/h', icon: Calendar }],
      },
    ];

    const entries = buildRailEntries(groups);

    expect(entries).toHaveLength(2);
    const [first, second] = entries;
    expect(first.kind).toBe('menu');
    if (first.kind !== 'menu') return;
    expect(first.sections.map(s => s.title)).toEqual(['Admin', 'Resources']);
    expect(first.sections.flatMap(s => s.items.map(i => i.title))).toEqual(['Users', 'Help']);
    expect(second).toMatchObject({ kind: 'item', startsGroup: true });
  });

  it('skips empty groups without leaving a divider', () => {
    const groups: NavGroup[] = [
      { title: 'Empty', items: [] },
      { title: 'Browse', items: [{ title: 'Shows', href: '/shows', icon: Calendar }] },
    ];

    expect(buildRailEntries(groups)).toEqual([
      expect.objectContaining({ kind: 'item', startsGroup: false }),
    ]);
  });

  it('folds a group with a rail link into one link entry carrying all its items', () => {
    const link = { id: 'my-club' as const, title: 'My Club', icon: Calendar, href: '/clubs/c1' };
    const groups: NavGroup[] = [
      { title: 'Show Day', items: [{ title: 'Ringside', href: '/at-show', icon: Calendar }] },
      {
        title: 'Browse',
        railLink: link,
        items: [
          { title: 'Shows', href: '/shows', icon: Calendar },
          { title: 'Dogs', href: '/dogs', icon: Calendar },
        ],
      },
    ];

    const entries = buildRailEntries(groups);

    expect(entries).toHaveLength(2);
    expect(entries[1]).toMatchObject({ kind: 'link', link, startsGroup: true });
    if (entries[1].kind !== 'link') return;
    expect(entries[1].items.map(i => i.href)).toEqual(['/shows', '/dogs']);
  });

  // The counts the rail menus and the short-screen spacing were sized against (MYK9-3561:
  // Shows, Dogs, People and Clubs are their own items). A change here is a design change.
  it.each([
    ['exhibitor only', [UserRole.EXHIBITOR], 4],
    ['judge only', [UserRole.JUDGE], 4],
    ['secretary + exhibitor', [UserRole.SECRETARY, UserRole.EXHIBITOR], 7],
    ['club admin + exhibitor', [UserRole.CLUB_ADMIN, UserRole.EXHIBITOR], 5],
    [
      'secretary + club admin + exhibitor',
      [UserRole.SECRETARY, UserRole.CLUB_ADMIN, UserRole.EXHIBITOR],
      8,
    ],
    ['site admin only', [UserRole.SITE_ADMIN], 1],
    [
      'site admin with every role',
      [
        UserRole.SITE_ADMIN,
        UserRole.SECRETARY,
        UserRole.CLUB_ADMIN,
        UserRole.JUDGE,
        UserRole.EXHIBITOR,
      ],
      9,
    ],
  ])('a %s rail (%j) has %i items', (_label, roles, expected) => {
    expect(railCount(roles)).toBe(expected);
  });
});

// MYK9-1525: a staff account that is also an exhibitor always has My Entries, entries or not.
describe('My Entries for staff who are also exhibitors', () => {
  it('is on the secretary + exhibitor rail', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.EXHIBITOR], CLUB);
    const hrefs = buildRailEntries(config.groups).flatMap(entry =>
      entry.kind === 'item' ? [entry.item.href] : []
    );
    expect(hrefs).toContain('/exhibitor/entries');
  });
});

// MYK9-1490, MYK9-3561: Home is the hub and the listed shows its workspaces, with Ringside (their
// live view) beside them; then the directories, My Entries, and the role-specific groups. A change
// here is a design change.
describe('rail order', () => {
  const CURRENT = [
    { show: showFactory.build({ id: 's1', name: 'Fall Classic' }), reason: 'next' as const },
  ];

  function railLabels(roles: UserRole[], railShows?: typeof CURRENT): string[] {
    const config = buildUnifiedSidebarConfig(roles, CLUB, railShows);
    return buildRailEntries(config.groups).map(entry =>
      entry.kind === 'item'
        ? railLabel(entry.item)
        : entry.kind === 'menu'
          ? entry.menu.title
          : entry.link.title
    );
  }

  it('reads Home, the show, Ringside, the directories, My Entries, My Club for a secretary', () => {
    expect(
      railLabels([UserRole.SECRETARY, UserRole.CLUB_ADMIN, UserRole.EXHIBITOR], CURRENT)
    ).toEqual([
      'Home',
      'Fall Classic',
      'Ringside',
      'Shows',
      'Dogs',
      'People',
      'Clubs',
      'My Entries',
      'My Club',
    ]);
  });

  it('puts Admin after My Entries and before My Club when the viewer holds every role', () => {
    expect(
      railLabels(
        [
          UserRole.SITE_ADMIN,
          UserRole.SECRETARY,
          UserRole.CLUB_ADMIN,
          UserRole.JUDGE,
          UserRole.EXHIBITOR,
        ],
        CURRENT
      )
    ).toEqual([
      'Home',
      'Fall Classic',
      'Ringside',
      'Shows',
      'Dogs',
      'People',
      'Clubs',
      'My Entries',
      'Admin',
      'My Club',
    ]);
  });

  it('starts a judge-only rail with Home, then Ringside', () => {
    expect(railLabels([UserRole.JUDGE]).slice(0, 2)).toEqual(['Home', 'Ringside']);
  });
});

describe('rail labels', () => {
  it('labels the secretary dashboard Home in the rail, with no shortened title', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const item = config.groups.flatMap(g => g.items).find(i => i.href === '/secretary/dashboard');

    expect(item && railLabel(item)).toBe('Home');
    expect(item && railAccessibleName(item)).toBe('Home');
  });

  it('uses the title unchanged when no rail title is set', () => {
    const item = { title: 'Show Management', href: '/secretary/dashboard', icon: Calendar };

    expect(railLabel(item)).toBe('Show Management');
    expect(railAccessibleName(item)).toBe('Show Management');
  });
});
