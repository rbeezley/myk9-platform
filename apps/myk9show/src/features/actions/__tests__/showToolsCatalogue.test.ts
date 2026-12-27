import { describe, it, expect } from 'vitest';
import {
  parseActionRouteContext,
  resolveActions,
  type ActionViewer,
  type AppAction,
} from '@/features/actions/actionRegistry';
import {
  SHOW_CATALOGUE_GROUPS,
  SHOW_CATALOGUE_ROW_IDS,
} from '@/features/actions/showToolsCatalogue';
import { rankLauncherRows } from '@/features/command-menu/launcherModel';

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const GROUP_IDS: readonly string[] = SHOW_CATALOGUE_GROUPS.map(group => group.id);

const secretary: ActionViewer = {
  canManageShow: true,
  canOperateShow: true,
  canCreateShows: true,
  canCreateDogs: true,
  canCreatePeople: true,
  canCreateClubs: true,
};

const inShow = (actions: AppAction[]) => actions.filter(a => GROUP_IDS.includes(a.group));
const resolveAt = (path: string, viewer: ActionViewer = secretary) =>
  inShow(resolveActions(parseActionRouteContext(path), viewer));

// The five tabs of a show, as their routes name them (Show Desk, Entry Forms, Finish, Reports, Details).
const TAB_PATHS = [
  `/shows/${SHOW_ID}`,
  `/shows/${SHOW_ID}/entries`,
  `/shows/${SHOW_ID}/results`,
  `/shows/${SHOW_ID}/reports`,
  `/shows/${SHOW_ID}/about`,
];

describe('the show catalogue is one list on every show tab (MYK9-3055)', () => {
  it('resolves identical rows, in identical positions, on all five tabs', () => {
    const shape = (path: string) => resolveAt(path).map(a => [a.id, a.group, a.label]);
    const [first, ...rest] = TAB_PATHS.map(shape);
    expect(first?.length).toBeGreaterThan(20);
    for (const other of rest) expect(other).toEqual(first);
  });

  it('keeps the page you are on: search-only links where the host is mounted, absolute elsewhere', () => {
    const href = (path: string, id: string) => resolveAt(path).find(a => a.id === id)?.href;
    // Show Desk hosts ?tool=, the shell hosts ?edit=true&editTab=.
    expect(href(TAB_PATHS[0]!, 'show-tool-access-codes')).toBe('?tool=access-codes');
    expect(href(TAB_PATHS[1]!, 'show-tool-access-codes')).toBe(
      `/shows/${SHOW_ID}?tool=access-codes`
    );
    expect(href(TAB_PATHS[1]!, 'show-tool-judges')).toBe('?edit=true&editTab=judges');
    expect(href(TAB_PATHS[1]!, 'show-tool-entry-fees')).toBe('?edit=true&editTab=fees');
    expect(href(`/shows/${SHOW_ID}/trials/t1`, 'show-tool-entry-fees')).toBe(
      `/shows/${SHOW_ID}?edit=true&editTab=fees`
    );
  });

  it('is the same for a viewer on a sibling route that mounts no shell, apart from where Edit show goes', () => {
    const ids = (path: string) => resolveAt(path).map(a => a.id);
    expect(ids(`/shows/${SHOW_ID}/trials/t1`)).toEqual(ids(TAB_PATHS[0]!));
  });

  it('carries every group, with Close the show in a block of its own', () => {
    const rows = resolveAt(TAB_PATHS[3]!);
    expect([...new Set(rows.map(a => a.group))]).toEqual(GROUP_IDS);
    expect(rows.filter(a => a.group === 'tools-close').map(a => a.id)).toEqual(['show-close-out']);
  });

  it('offers every static row id, none twice', () => {
    const ids = resolveAt(TAB_PATHS[1]!).map(a => a.id);
    for (const id of SHOW_CATALOGUE_ROW_IDS) expect(ids).toContain(`show-tool-${id}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('takes the page-registered badge for a row but never adds a row of its own', () => {
    const rows = inShow(
      resolveActions(parseActionRouteContext(TAB_PATHS[3]!), {
        ...secretary,
        showTools: [
          {
            id: 'entry-list-waitlist',
            group: 'entry-lists',
            title: 'Waitlist',
            attentionLabel: '7',
            attentionTone: 'routine',
          },
          { id: 'not-in-the-catalogue', group: 'show-day', title: 'Stray' },
        ],
      })
    );
    const waitlist = rows.find(a => a.id === 'show-tool-entry-list-waitlist');
    expect(waitlist).toMatchObject({ badge: '7', badgeTone: 'routine' });
    expect(rows.some(a => a.label === 'Stray')).toBe(false);
  });

  it('drops the row a "This show uses..." switch turned off, whatever tab she is on', () => {
    const rows = inShow(
      resolveActions(parseActionRouteContext(TAB_PATHS[4]!), {
        ...secretary,
        hiddenToolIds: new Set(['volunteers', 'self-checkin']),
      })
    );
    const ids = rows.map(a => a.id);
    expect(ids).not.toContain('show-tool-volunteers');
    expect(ids).not.toContain('show-tool-self-checkin');
    expect(ids).toContain('show-tool-access-codes');
  });

  it('keeps a page-registered reason on Add late entry, below the role and closed-show reasons', () => {
    const late = (viewer: ActionViewer) =>
      inShow(
        resolveActions(parseActionRouteContext(TAB_PATHS[1]!), {
          ...viewer,
          showTools: [
            {
              id: 'late-entry',
              group: 'show-day',
              title: 'x',
              disabledReason: 'No classes with space',
            },
          ],
        })
      ).find(a => a.id === 'show-tool-late-entry');
    expect(late(secretary)?.disabledReason).toBe('No classes with space');
    expect(late({ ...secretary, showStatus: 'completed' })?.disabledReason).not.toBe(
      'No classes with space'
    );
    expect(late({ ...secretary, canOperateShow: false })?.disabledReason).toBe(
      'Trial secretary access only'
    );
  });

  it('withholds Close the show before the show starts and after it is closed', () => {
    const has = (viewer: ActionViewer) =>
      resolveAt(TAB_PATHS[0]!, viewer).some(a => a.id === 'show-close-out');
    expect(has({ ...secretary, showStarted: false })).toBe(false);
    expect(has({ ...secretary, showStatus: 'completed' })).toBe(false);
    expect(has({ ...secretary, showStarted: true })).toBe(true);
  });
});

describe('search finds the secretary audit tasks in her own words (MYK9-3055)', () => {
  const rows = resolveAt(TAB_PATHS[0]!).map(a => ({
    id: a.id,
    label: a.label,
    kind: 'action' as const,
    keywords: [...(a.aliases ?? []), ...(a.description ? [a.description] : [])],
  }));
  const top = (query: string, count = 4) =>
    rankLauncherRows(rows, query, Number.POSITIVE_INFINITY)
      .slice(0, count)
      .map(row => row.id);

  it.each([
    ['1. change a class fee', 'class fee', 'show-tool-entry-fees'],
    ['1. change a class fee', 'fee', 'show-tool-entry-fees'],
    ["2. a judge's daily entry limit", 'limit', 'show-tool-entry-limits'],
    ["2. a judge's daily entry limit", 'daily', 'show-tool-entry-limits'],
    ['2. a judge entry limit', 'cap', 'show-tool-entry-limits'],
    ['3. add a mailed entry', 'mailed', 'show-add-mail-in-entry'],
    ['3. add a mailed entry', 'paper', 'show-add-mail-in-entry'],
    ['3. add a mailed entry', 'phone', 'show-add-mail-in-entry'],
    ['4. who owes money', 'owe', 'show-tool-unpaid-entries'],
    ['4. who owes money', 'unpaid', 'show-tool-unpaid-entries'],
    ['5. promote from the waitlist', 'waitlist', 'show-tool-entry-list-waitlist'],
    ['6. email all exhibitors', 'email everyone', 'show-tool-message-exhibitors'],
    ['7. print a running order', 'run order', 'show-tool-run-order'],
    ['7. print a running order', 'running order', 'show-tool-run-order'],
    ["8. a dog's results", 'results', 'show-tool-results-sheet'],
    ['9. a financial report', 'financial', 'show-tool-financial-report'],
  ])('%s: typing "%s" lists %s near the top', (_task, query, id) => {
    expect(top(query)).toContain(id);
  });
});

describe('search finds the destinations added after the first catalogue (MYK9-3150)', () => {
  const rowsAt = (path: string) =>
    resolveAt(path).map(a => ({
      id: a.id,
      label: a.label,
      kind: 'action' as const,
      keywords: [...(a.aliases ?? []), ...(a.description ? [a.description] : [])],
    }));
  const first = (path: string, query: string) =>
    rankLauncherRows(rowsAt(path), query, Number.POSITIVE_INFINITY)[0]?.id;

  it.each(TAB_PATHS)('on %s, the exact destination is the first suggestion', path => {
    expect(first(path, 'ribbon')).toBe('show-tool-ribbon-counts');
    expect(first(path, 'ribbon counts')).toBe('show-tool-ribbon-counts');
    expect(first(path, 'waiver')).toBe('show-tool-club-waivers');
    expect(first(path, 'day-of')).toBe('show-tool-day-of-entries');
    expect(first(path, 'day of show')).toBe('show-tool-day-of-entries');
    expect(first(path, 'qr')).toBeDefined();
  });

  it('QR reaches the two tools that use one', () => {
    const ids = rankLauncherRows(rowsAt(TAB_PATHS[0]!), 'qr', Number.POSITIVE_INFINITY).map(
      r => r.id
    );
    expect(ids).toEqual(
      expect.arrayContaining(['show-tool-day-of-entries', 'show-tool-self-checkin'])
    );
    // The manual roster has no QR code, so it must not turn up for one.
    expect(ids).not.toContain('show-tool-check-in-desk');
  });

  it('opens Ribbon Counts and the two Venue & policies cards, keeping the page she is on', () => {
    const href = (path: string, id: string) => resolveAt(path).find(a => a.id === id)?.href;
    expect(href(TAB_PATHS[3]!, 'show-tool-ribbon-counts')).toBe(
      `/shows/${SHOW_ID}/reports?report=ribbon-counts`
    );
    expect(href(TAB_PATHS[1]!, 'show-tool-club-waivers')).toBe('?edit=true&editTab=venue');
    expect(href(`/shows/${SHOW_ID}/trials/t1`, 'show-tool-day-of-entries')).toBe(
      `/shows/${SHOW_ID}?edit=true&editTab=venue&editFocus=day-of-entries`
    );
  });
});

describe('the Random draw row (MYK9-3423)', () => {
  const rows = (draw?: { run: boolean }) =>
    resolveAt(TAB_PATHS[0]!, { ...secretary, ...(draw ? { draw } : {}) });
  const row = (draw?: { run: boolean }) => rows(draw).find(a => a.id === 'show-tool-random-draw');

  it('is offered for a random-draw show only, just above the Waitlist', () => {
    expect(row()).toBeUndefined();
    const ids = rows({ run: false }).map(a => a.id);
    expect(ids.indexOf('show-tool-random-draw')).toBe(
      ids.indexOf('show-tool-entry-list-waitlist') - 1
    );
    expect(row({ run: false })?.href).toBe(
      `/shows/${SHOW_ID}/entries?tab=exceptions&exception=waitlist`
    );
  });

  it('is the first answer to "draw"', () => {
    const searchable = rows({ run: false }).map(a => ({
      id: a.id,
      label: a.label,
      kind: 'action' as const,
      keywords: [...(a.aliases ?? []), ...(a.description ? [a.description] : [])],
    }));
    expect(rankLauncherRows(searchable, 'draw')[0]?.id).toBe('show-tool-random-draw');
  });

  it('points at the results once the draw has run', () => {
    expect(row({ run: true })?.description).toBe('View draw results and waitlist order');
  });
});

describe('the shorter menu (MYK9-3660)', () => {
  const rows = () => resolveAt(TAB_PATHS[1]!);
  const listed = () => rows().filter(a => !a.typedOnly);

  it('leaves these to search, so nothing is lost and the menu is shorter', () => {
    expect(
      rows()
        .filter(a => a.typedOnly)
        .map(a => a.label)
    ).toEqual([
      'Email delivery status',
      'Add or manage judges',
      'Entry fees',
      'Day-of entries',
      'Club waivers',
      'Ribbon counts',
      'Results sheet',
      'Armband labels',
      'Financial report',
    ]);
    expect(listed().map(a => a.label)).toContain('More reports and labels');
    expect(listed().find(a => a.id === 'show-tool-all-reports')?.href).toBe(
      `/shows/${SHOW_ID}/reports`
    );
  });

  it('keeps Add late entry, Registration number needed, Add trial and Add classes listed', () => {
    const labels = listed().map(a => a.label);
    for (const label of [
      'Add late entry',
      'Registration number needed',
      'Add trial',
      'Add classes',
    ]) {
      expect(labels).toContain(label);
    }
  });

  it.each([
    ['judges', 'show-tool-judges'],
    ['select classes', 'show-select-classes'],
    ['entry limits', 'show-tool-entry-limits'],
    ['judge limits', 'show-tool-entry-limits'],
  ])('still finds a renamed row by its old words: %s', (query, id) => {
    const searchable = rows().map(a => ({
      id: a.id,
      label: a.label,
      keywords: [...(a.aliases ?? []), ...(a.description ? [a.description] : [])],
      kind: 'action' as const,
    }));
    expect(rankLauncherRows(searchable, query)[0]?.id).toBe(id);
  });
});
