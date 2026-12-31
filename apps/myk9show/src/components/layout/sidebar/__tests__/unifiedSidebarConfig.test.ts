import { describe, it, expect } from 'vitest';
import { showFactory } from '@/test/utils/factories';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';
import type { ClubContext } from '../unifiedSidebarConfig';
import { UserRole } from '@/types/auth-types';

describe('buildUnifiedSidebarConfig — Phase 1 nav pruning', () => {
  // ── Admin ────────────────────────────────────────────────────────────────
  it('admin sidebar keeps operational items together', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const adminGroup = config.groups.find(g => g.title === 'Admin');
    const titles = adminGroup?.items.map(i => i.title) ?? [];
    expect(titles).toEqual([
      'Dashboard',
      'System Health',
      'Users',
      'Role Requests',
      'Onboarding',
      'Roles & Permissions',
      'Payments',
      'Deleted Items',
      'Sport Rules',
    ]);
  });

  it('puts Deleted Items in the Admin menu, linked to its page', () => {
    const item = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN])
      .groups.find(g => g.title === 'Admin')
      ?.items.find(i => i.title === 'Deleted Items');
    expect(item?.href).toBe('/admin/deleted-items');
  });

  it('shows the waiting-clubs count on Onboarding only when it is not zero', () => {
    const onboarding = (count: number | undefined) =>
      buildUnifiedSidebarConfig([UserRole.SITE_ADMIN], undefined, undefined, {
        clubsWaiting: count,
      })
        .groups.find(g => g.title === 'Admin')
        ?.items.find(i => i.title === 'Onboarding');

    expect(onboarding(3)?.badge).toBe('3');
    expect(onboarding(0)?.badge).toBeUndefined();
    expect(onboarding(undefined)?.badge).toBeUndefined();
  });

  it('admin sidebar puts Support and Help in a final Resources group', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const resourcesGroup = config.groups.find(g => g.title === 'Resources');

    expect(resourcesGroup?.items.map(i => i.title)).toEqual(['Support', 'Help']);
    expect(config.groups.at(-1)?.title).toBe('Resources');
  });

  it('admin sidebar uses plain language and omits redundant descriptions', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const adminItems = config.groups.find(g => g.title === 'Admin')?.items ?? [];

    expect(adminItems.find(i => i.title === 'Dashboard')?.description).toBeUndefined();
    expect(adminItems.find(i => i.title === 'Users')?.description).toBeUndefined();
    expect(adminItems.find(i => i.title === 'System Health')?.description).toBe(
      'Deployment and data checks'
    );
  });

  it('admin sidebar omits all parked items', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const adminGroup = config.groups.find(g => g.title === 'Admin');
    const titles = adminGroup?.items.map(i => i.title) ?? [];
    for (const parked of [
      'Alerts',
      'Performance',
      'Analytics',
      'Data Lifecycle',
      'Performance Mode',
      'Load Testing',
      'Sync',
      'Permission Audit',
    ]) {
      expect(titles, `"${parked}" should be absent`).not.toContain(parked);
    }
  });

  it('admin sidebar links Sport Rules to the guarded read-only surface', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const item = config.groups
      .find(group => group.title === 'Admin')
      ?.items.find(navItem => navItem.title === 'Sport Rules');

    expect(item?.href).toBe('/admin/templates');
    expect(item?.description).toBe('Seeded class rules by registry (read-only)');
  });

  it('pure site-admin sidebar stays focused on admin operations', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    expect(config.groups.map(g => g.title)).toEqual(['Admin', 'Resources']);
  });

  it('site admin with secretary role still gets staff workflow groups', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN, UserRole.SECRETARY]);
    const titles = config.groups.map(g => g.title);
    expect(titles).toContain('Admin');
    const items = config.groups.flatMap(g => g.items.map(i => i.title));
    expect(items).toEqual(expect.arrayContaining(['Home', 'Ringside', 'Shows', 'People']));
    expect(titles.at(-1)).toBe('Resources');
  });

  // ── Home ─────────────────────────────────────────────────────────────────
  it('the first block is Home and Ringside when there is no show to list', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.EXHIBITOR]);
    expect(config.groups[0]?.items.map(i => i.title)).toEqual(['Home', 'Ringside']);
    // Today's show is the top of the Shows list's Today group now (MYK9-1213).
    const hrefs = config.groups.flatMap(g => g.items.map(i => i.href));
    expect(hrefs.filter(href => /^\/shows\/[^/?]+/.test(href))).toEqual([]);
    expect(hrefs).toContain('/shows');
  });

  it('Home group omits Messages because Message Center is the communication hub', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const group = config.groups[0];
    const titles = group?.items.map(i => i.title) ?? [];

    expect(titles).not.toContain('Messages');
    expect(group?.items.some(i => i.href === '/secretary/messages')).toBe(false);
  });

  it('Home group omits Add Show and other parked items', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const group = config.groups[0];
    const titles = group?.items.map(i => i.title) ?? [];
    for (const absent of [
      'Add Show',
      'Check-In',
      'Volunteers',
      'Settings',
      'Wait List',
      'Run Orders',
      'Pipeline',
    ]) {
      expect(titles, `"${absent}" should be absent`).not.toContain(absent);
    }
  });

  it('Home href is /secretary/dashboard for secretaries', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const group = config.groups[0];
    const item = group?.items.find(i => i.title === 'Home');
    expect(item?.href).toBe('/secretary/dashboard');
    expect(item?.description).toBeUndefined();
  });

  it('club admins use the My Club Members destination as their dashboard', () => {
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN]);

    expect(config.groups.flatMap(g => g.items).find(i => i.title === 'Home')).toBeUndefined();
    expect(config.groups.find(g => g.title === 'My Club')?.items.map(item => item.title)).toEqual([
      'Members',
      'Payments',
    ]);
    expect(
      config.groups.flatMap(g => g.items).filter(item => item.href === '/club-admin/members')
    ).toHaveLength(1);
    expect(config.dashboardHref).toBe('/club-admin/members');
  });

  it('club admin gets My Club links only from a validated live-club context', () => {
    const clubContext: ClubContext = { clubId: 'club-1', clubName: 'Heartland Club' };
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN], clubContext);
    const group = config.groups.find(g => g.title === 'My Club');

    expect(group?.items.map(item => item.href)).toEqual([
      '/shows?club=club-1',
      '/club-admin/members',
      '/club-admin/payments',
      '/clubs/club-1',
    ]);
    expect(group?.railLink).toMatchObject({ id: 'my-club', href: '/clubs/club-1' });
    expect(group?.railMenu).toBeUndefined();
    expect(group?.items.find(item => item.title === 'Club Profile')?.description).toBeUndefined();
    expect(group?.items.find(item => item.title === 'Members')?.description).toBeUndefined();
  });

  it('club admin keeps stable My Club links without validated context', () => {
    const config = buildUnifiedSidebarConfig([UserRole.CLUB_ADMIN]);

    const group = config.groups.find(g => g.title === 'My Club');
    expect(group?.items.map(item => item.href)).toEqual([
      '/club-admin/members',
      '/club-admin/payments',
    ]);
    expect(group?.railLink).toBeUndefined();
    expect(group?.railMenu).toBeDefined();
  });

  it('Home group omits standalone Entries, Reports, Results, and Submit Results', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const group = config.groups[0];
    const titles = group?.items.map(i => i.title) ?? [];
    for (const removed of ['Entries', 'Reports', 'Results', 'Submit Results']) {
      expect(titles, `"${removed}" should be absent from sidebar`).not.toContain(removed);
    }
  });

  // ── Judging ──────────────────────────────────────────────────────────────
  it('judging section is absent for JUDGE role', () => {
    const config = buildUnifiedSidebarConfig([UserRole.JUDGE]);
    const judging = config.groups.find(g => g.title === 'Judging');
    expect(judging).toBeUndefined();
  });

  it('judging section is absent even when JUDGE is combined with EXHIBITOR', () => {
    const config = buildUnifiedSidebarConfig([UserRole.JUDGE, UserRole.EXHIBITOR]);
    const judging = config.groups.find(g => g.title === 'Judging');
    expect(judging).toBeUndefined();
  });

  // ── Exhibitor-only ───────────────────────────────────────────────────────
  it('exhibitor-only sidebar omits the additional access path (moved to Account settings)', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const allTitles = config.groups.flatMap(g => g.items.map(i => i.title));
    expect(allTitles).toEqual(['My Shows', 'My Dogs', 'Find Shows', 'My Payments', 'Ringside']);
    expect(allTitles).not.toContain('Request additional access');
  });

  it('exhibitor-only sidebar omits descriptions from self-explanatory destinations', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const items = config.groups.flatMap(g => g.items);

    expect(items.find(item => item.title === 'My Dogs')?.description).toBeUndefined();
    expect(items.find(item => item.title === 'Ringside')?.description).toBeDefined();
  });

  // The nav description is a promise about what the destination holds. Receipts
  // are entry-scoped and live on My Shows (/exhibitor/entries) — the payments
  // page only links out to them, and its own header says as much. Promising
  // receipts here sent exhibitors to the wrong surface.
  it('My Payments description does not promise receipts', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const item = config.groups.flatMap(g => g.items).find(i => i.title === 'My Payments');

    expect(item?.description).toBe('Your balance and online entry payments');
    expect(item?.description).not.toMatch(/receipt/i);
  });

  // Same defect class as My Payments: the directory is hand-authored, excludes
  // redirect-only routes by design, and renders its own "Directory drift" panel
  // listing what it lacks — so "every page" was contradicted on-screen.
  it('Help description does not claim the directory covers every page', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SITE_ADMIN]);
    const item = config.groups.flatMap(g => g.items).find(i => i.title === 'Help');

    expect(item?.description).toBe('Page directory, grouped by role');
    expect(item?.description).not.toMatch(/every/i);
  });

  // The permanent Ringside entry targets the bare /at-show route, which resolves
  // the showId at the destination (RingsideEntryPage) — so a static link is safe
  // for an exhibitor with several shows. It replaces the old retired
  // /exhibitor/show-day link (still asserted absent below).
  it('exhibitor-only sidebar includes a Ringside item pointing at /at-show', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const item = config.groups.flatMap(g => g.items).find(i => i.title === 'Ringside');
    expect(item?.href).toBe('/at-show');
  });

  it('exhibitor-only sidebar never links to the retired /exhibitor/show-day route', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const allHrefs = config.groups.flatMap(g => g.items.map(i => i.href));
    expect(allHrefs).not.toContain('/exhibitor/show-day');
  });

  it('exhibitor-only sidebar has no two items pointing at the same href', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const allHrefs = config.groups.flatMap(g => g.items.map(i => i.href));
    expect(new Set(allHrefs).size).toBe(allHrefs.length);
  });

  it('exhibitor-only My Shows href is /exhibitor/entries', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const item = config.groups.flatMap(g => g.items).find(i => i.title === 'My Shows');
    expect(item?.href).toBe('/exhibitor/entries');
  });

  it('exhibitor-only My Dogs href is /dogs', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const item = config.groups.flatMap(g => g.items).find(i => i.title === 'My Dogs');
    expect(item?.href).toBe('/dogs');
  });

  it('exhibitor-only sidebar omits Profile, Settings, My Entries, Home', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR]);
    const allTitles = config.groups.flatMap(g => g.items.map(i => i.title));
    for (const absent of ['Profile', 'Settings', 'My Entries', 'Home']) {
      expect(allTitles, `"${absent}" should be absent`).not.toContain(absent);
    }
  });

  // ── Directories (multi-role) ──────────────────────────────────────────────
  const hrefsOf = (roles: readonly UserRole[]) =>
    buildUnifiedSidebarConfig(roles).groups.flatMap(g => g.items.map(i => i.href));

  it('lists Shows, Dogs, People and Clubs as their own items for a secretary', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY]);
    const group = config.groups.find(g => g.items.some(i => i.href === '/shows'));

    expect(group?.items.map(i => i.title)).toEqual(['Shows', 'Dogs', 'People', 'Clubs']);
    expect(group?.railLink).toBeUndefined();
    expect(group?.items.every(item => item.description === undefined)).toBe(true);
  });

  it('gives a judge Shows and My Dogs, never People or Clubs', () => {
    expect(hrefsOf([UserRole.JUDGE])).toEqual(['/judge/dashboard', '/at-show', '/shows', '/dogs']);
  });

  it.each([
    ['judge', [UserRole.JUDGE]],
    ['judge + exhibitor', [UserRole.JUDGE, UserRole.EXHIBITOR]],
    ['steward + exhibitor', [UserRole.STEWARD, UserRole.EXHIBITOR]],
    ['chairman', [UserRole.CHAIRMAN]],
  ] as const)('labels the Dogs item My Dogs for %s', (_label, roles) => {
    const dogs = buildUnifiedSidebarConfig(roles)
      .groups.flatMap(group => group.items)
      .find(item => item.href === '/dogs');

    expect(dogs?.title).toBe('My Dogs');
  });

  it('has no section headings above the everyday items', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.EXHIBITOR]);
    expect(config.groups.map(g => g.title)).toEqual(['', '', '']);
  });

  // ── My Entries (multi-role exhibitor) ────────────────────────────────────
  it('adds only My Entries for a staff member who also exhibits', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.EXHIBITOR]);

    expect(config.groups.at(-1)?.items.map(i => [i.title, i.href])).toEqual([
      ['My Entries', '/exhibitor/entries'],
    ]);
  });

  // ── Ringside — permanent for staff roles ─────────────────────────────────
  it.each([
    ['secretary', [UserRole.SECRETARY]],
    ['judge', [UserRole.JUDGE]],
    ['club admin', [UserRole.CLUB_ADMIN]],
    ['chairman', [UserRole.CHAIRMAN]],
    ['steward', [UserRole.STEWARD]],
  ] as const)('multi-role sidebar (%s) lists Ringside → /at-show first', (_label, roles) => {
    const config = buildUnifiedSidebarConfig([...roles]);
    const item = config.groups[0]?.items.find(i => i.title === 'Ringside');

    expect(item?.href).toBe('/at-show');
  });

  it('judge-only sidebar starts with Home, the judge dashboard (MYK9-2878)', () => {
    const config = buildUnifiedSidebarConfig([UserRole.JUDGE]);
    expect(config.groups[0]?.items[0]).toMatchObject({ title: 'Home', href: '/judge/dashboard' });
  });

  it('a secretary who also judges keeps the one secretary Home', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.JUDGE]);
    const homes = config.groups.flatMap(g => g.items).filter(i => i.title === 'Home');
    expect(homes.map(h => h.href)).toEqual(['/secretary/dashboard']);
  });

  it('judge-only sidebar surfaces Ringside after Home', () => {
    const config = buildUnifiedSidebarConfig([UserRole.JUDGE]);
    const hrefs = config.groups.flatMap(g => g.items.map(i => i.href));
    expect(hrefs).toContain('/at-show');
  });

  // The exhibitor-block item and the multi-role "Show Day" group are gated by
  // mutually-exclusive branches (isExhibitorOnly), so no user should ever see
  // two Ringside entries. Pin that for the exhibitor-with-another-role case.
  it('secretary+exhibitor sidebar has exactly one Ringside item', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY, UserRole.EXHIBITOR]);
    const ringside = config.groups.flatMap(g => g.items).filter(i => i.href === '/at-show');
    expect(ringside).toHaveLength(1);
  });
});

describe('buildUnifiedSidebarConfig — show shortcuts', () => {
  const railShow = (
    id: string,
    name: string,
    reason: 'today' | 'pinned' | 'next' | 'finished'
  ) => ({
    show: showFactory.build({ id, name, startDate: '2027-02-13', endDate: '2027-02-14' }),
    reason,
  });
  const LONG = 'Heartland Spring Nosework Trial';

  it('puts them in their own group between Home and Ringside, in the order given', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY], undefined, [
      railShow('s1', 'Fixture', 'today'),
      railShow('s2', LONG, 'pinned'),
    ]);

    expect(config.groups.slice(0, 3).map(group => group.items.map(i => i.href))).toEqual([
      ['/secretary/dashboard'],
      ['/shows/s1', '/shows/s2'],
      ['/at-show'],
    ]);
  });

  it.each([
    ['today', 'Today'],
    ['next', 'Next'],
    ['finished', 'Wrap Up'],
  ] as const)('labels a %s show "%s" above its name', (reason, word) => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY], undefined, [
      railShow('s1', LONG, reason),
    ]);
    const item = config.groups[1].items[0];

    expect(item.caption).toBe(word);
    expect(item.railTitle).toBe('Heartland Spring…');
    expect(item.meta).toMatch(/Feb 13/);
    expect(item.tooltip).toContain(`${LONG}. ${word}`);
  });

  it('draws one Pinned heading over the pinned shows, not a label on each', () => {
    const config = buildUnifiedSidebarConfig([UserRole.SECRETARY], undefined, [
      railShow('s1', 'First', 'pinned'),
      railShow('s2', 'Second', 'pinned'),
    ]);
    const [first, second] = config.groups[1].items;

    expect(first.heading?.title).toBe('Pinned');
    expect(second.heading).toBeUndefined();
    expect([first.compact, second.compact]).toEqual([true, true]);
    expect(first.caption).toBeUndefined();
  });

  it('lists none for an exhibitor-only account', () => {
    const config = buildUnifiedSidebarConfig([UserRole.EXHIBITOR], undefined, [
      railShow('s1', 'First', 'next'),
    ]);

    expect(config.groups.flatMap(g => g.items).map(i => i.href)).not.toContain('/shows/s1');
  });
});
