import { describe, expect, it } from 'vitest';
import {
  groupRankedRows,
  launcherArrowTarget,
  launcherLayout,
  rankLauncherRows,
  type SearchableRow,
} from '@/features/command-menu/launcherModel';

interface G {
  id: string;
  size: number;
}

const group = (id: string, size = 3): G => ({ id, size });
const layoutOf = (groups: G[]) =>
  launcherLayout(groups, g => g.size).columns.map(column => column.map(g => g.id));

describe('launcherLayout: columns follow the content (MYK9-2754)', () => {
  it('gives a show page its three show groups side by side, with Create new kept apart', () => {
    const layout = launcherLayout(
      [group('show', 6), group('show-day', 5), group('show-logistics', 5), group('create', 4)],
      g => g.size
    );
    expect(layout.columns.map(column => column.map(g => g.id))).toEqual([
      ['show'],
      ['show-day'],
      ['show-logistics'],
    ]);
    expect(layout.create?.id).toBe('create');
  });

  it('keeps the show catalogue to three columns and draws Close the show apart (MYK9-3055)', () => {
    const layout = launcherLayout(
      [
        group('tools-entries', 8),
        group('tools-show-day', 5),
        group('tools-messages', 3),
        group('tools-setup', 7),
        group('tools-reports', 5),
        group('tools-logistics', 5),
        group('tools-close', 1),
        group('create', 4),
      ],
      g => g.size
    );
    expect(layout.columns.length).toBeLessThanOrEqual(3);
    expect(layout.columns.flat().map(g => g.id)).toEqual([
      'tools-entries',
      'tools-show-day',
      'tools-messages',
      'tools-setup',
      'tools-reports',
      'tools-logistics',
    ]);
    expect(layout.close?.id).toBe('tools-close');
    expect(layout.create?.id).toBe('create');
  });

  it("balances a show's six groups into three near-equal columns (MYK9-3120)", () => {
    // Row counts of a show's groups, a heading counting as one row more.
    const sizes = [8, 4, 3, 7, 5, 5];
    const groups = sizes.map((size, index) => group(`g${index}`, size));
    const columns = launcherLayout(groups, g => g.size).columns;
    expect(columns.map(column => column.map(g => g.id))).toEqual([
      ['g0', 'g1'],
      ['g2', 'g3'],
      ['g4', 'g5'],
    ]);
    const rows = columns.map(column => column.reduce((sum, g) => sum + g.size + 1, 0));
    expect(Math.max(...rows) - Math.min(...rows)).toBeLessThanOrEqual(3);
  });

  it('gives a page with one short group a single column', () => {
    expect(layoutOf([group('page', 2), group('create', 1)])).toEqual([['page']]);
  });

  it('gives two groups two columns', () => {
    expect(layoutOf([group('page'), group('show')])).toEqual([['page'], ['show']]);
  });

  it('lists no columns when only Create new is there', () => {
    const layout = launcherLayout([group('create', 4)], g => g.size);
    expect(layout.columns).toEqual([]);
    expect(layout.create?.id).toBe('create');
  });

  it('never uses more than three columns, keeping every group whole and in order', () => {
    const columns = layoutOf([
      group('page', 2),
      group('show', 6),
      group('entry-lists', 5),
      group('show-day', 5),
      group('show-logistics', 5),
    ]);
    expect(columns).toHaveLength(3);
    expect(columns.flat()).toEqual(['page', 'show', 'entry-lists', 'show-day', 'show-logistics']);
    for (const column of columns) expect(column.length).toBeGreaterThan(0);
  });
});

const row = (id: string, label: string, kind: SearchableRow['kind'], keywords: string[] = []) => ({
  id,
  label,
  kind,
  keywords,
});

describe('rankLauncherRows: the order typed results rank in', () => {
  const rows = [
    row('dog-1', 'Rex', 'data', ['Golden Retriever']),
    row('nav-dogs', 'Dogs', 'navigation'),
    row('create-dog', 'Add dog', 'action', ['new', 'create']),
    row('show-settings', 'Edit show', 'action'),
  ];

  it('lists matching actions above places, and places above records, among loose matches', () => {
    expect(rankLauncherRows(rows, 'o').map(r => r.id)).toEqual([
      'create-dog',
      'show-settings',
      'nav-dogs',
      // Rex holds no "o"; only its breed does.
      'dog-1',
    ]);
  });

  it('ranks a label that starts with the query first, whatever its kind (MYK9-2764)', () => {
    // "Dogs" starts with "d"; Add dog and Edit show only hold one.
    expect(rankLauncherRows(rows, 'd').map(r => r.id)).toEqual([
      'nav-dogs',
      'create-dog',
      'show-settings',
      'dog-1',
    ]);
    // Several prefix matches keep kind order among themselves.
    const all = rankLauncherRows(
      [row('dog-2', 'Dog Star', 'data'), row('nav-dogs', 'Dogs', 'navigation'), rows[2]!],
      'dog'
    );
    expect(all.map(r => r.id)).toEqual(['nav-dogs', 'dog-2', 'create-dog']);
  });

  it('puts a label that starts with the query above one that only contains it, then keywords', () => {
    const ranked = rankLauncherRows(
      [
        row('a', 'Print entry forms', 'action'),
        row('b', 'Add entry', 'action', ['mail-in']),
        row('c', 'Entry lists', 'action'),
        row('d', 'Close the show', 'action', ['entry close']),
      ],
      'entry'
    );
    expect(ranked.map(r => r.id)).toEqual(['c', 'b', 'a', 'd']);
  });

  it('never ranks an alias match above a visible label match', () => {
    const ranked = rankLauncherRows(
      [
        row('add-entry', 'Add entry', 'action', ['mail-in']),
        row('email', 'Email delivery', 'action'),
      ],
      'mail'
    );
    expect(ranked.map(r => r.id)).toEqual(['email', 'add-entry']);
  });

  it('matches the words of a command or place in order, with text between them', () => {
    const presets = [
      row('nav-entries-payment-due', 'Open Entry Forms — payment due', 'navigation'),
      row('nav-entries-needs-review', 'Open Entry Forms — needs review', 'navigation'),
      row('show-add-mail-in-entry', 'Add entry', 'action', ['mail-in', 'paper']),
    ];
    expect(rankLauncherRows(presets, 'entry payment').map(r => r.id)).toEqual([
      'nav-entries-payment-due',
    ]);
    expect(rankLauncherRows(presets, 'add paper').map(r => r.id)).toEqual([
      'show-add-mail-in-entry',
    ]);
  });

  it('answers an exact alias without gathering its letters from another row (MYK9-3316)', () => {
    const ranked = rankLauncherRows(
      [
        row('financial', 'Financial report', 'action'),
        row('limits', 'Entry limits', 'action', ['cap']),
      ],
      'cap'
    );
    expect(ranked.map(r => r.id)).toEqual(['limits']);
  });

  it('ranks a loose match on a label above one that needs an alias (MYK9-3316)', () => {
    const ranked = rankLauncherRows(
      [
        row('alias', 'Zebra tools', 'action', ['payment report']),
        row('label', 'Payment report', 'action'),
      ],
      'pymt rep'
    );
    expect(ranked.map(r => r.id)).toEqual(['label', 'alias']);
  });

  it('never gathers letters across words or from the middle of one (MYK9-3425)', () => {
    const rows = [
      row('financial', 'Financial report', 'action', ['Totals and outstanding']),
      row('pulls', 'Pulls', 'action', ['withdraw']),
      row('email', 'Email delivery status', 'action', ['delivery status']),
    ];
    for (const query of ['catalog', 'draw', 'delete class']) {
      expect(rankLauncherRows(rows, query)).toEqual([]);
    }
  });

  it('reads a hyphenated word typed with or without the hyphen, and skips filler words', () => {
    const rows = [row('desk', 'Check-in desk', 'action')];
    for (const query of ['checkin', 'check in', 'desk for check']) {
      expect(rankLauncherRows(rows, query).map(r => r.id)).toEqual(['desk']);
    }
  });

  it('finds an action by an alias it never displays', () => {
    expect(rankLauncherRows(rows, 'new').map(r => r.id)).toEqual(['create-dog']);
  });

  it('lists nothing for an empty query', () => {
    expect(rankLauncherRows(rows, '   ')).toEqual([]);
  });

  it('caps records, and never actions', () => {
    const many = [
      ...Array.from({ length: 8 }, (_, i) => row(`dog-${i}`, `Rover ${i}`, 'data')),
      ...Array.from({ length: 7 }, (_, i) => row(`act-${i}`, `Rover act ${i}`, 'action')),
    ];
    const ranked = rankLauncherRows(many, 'rover', 5);
    expect(ranked.filter(r => r.kind === 'data')).toHaveLength(5);
    expect(ranked.filter(r => r.kind === 'action')).toHaveLength(7);
  });
});

describe('launcherArrowTarget: Left and Right move across columns', () => {
  const columns = [['edit', 'add-entry', 'add-trial'], ['check-in', 'codes'], [], ['notes']];
  const create = ['add-show', 'add-dog'];

  it('keeps the row position, or the last row of a shorter column', () => {
    expect(launcherArrowTarget(columns, create, 'add-entry', 1)).toBe('codes');
    expect(launcherArrowTarget(columns, create, 'add-trial', 1)).toBe('codes');
    expect(launcherArrowTarget(columns, create, 'codes', -1)).toBe('add-entry');
  });

  it('skips an empty column, and stops at the edges', () => {
    expect(launcherArrowTarget(columns, create, 'check-in', 1)).toBe('notes');
    expect(launcherArrowTarget(columns, create, 'notes', 1)).toBeUndefined();
    expect(launcherArrowTarget(columns, create, 'edit', -1)).toBeUndefined();
  });

  it('steps along the Create new bar', () => {
    expect(launcherArrowTarget(columns, create, 'add-show', 1)).toBe('add-dog');
    expect(launcherArrowTarget(columns, create, 'add-dog', 1)).toBeUndefined();
    expect(launcherArrowTarget(columns, create, 'add-dog', -1)).toBe('add-show');
  });

  it('does nothing for a value it does not know', () => {
    expect(launcherArrowTarget(columns, create, 'missing', 1)).toBeUndefined();
  });
});

describe('groupRankedRows: typed results keep their headings (MYK9-2764)', () => {
  it('puts each group where its best row ranks, rows in ranked order', () => {
    const ranked = ['select', 'shows', 'self', 'close'];
    const groupOf = (id: string) =>
      ({ select: { id: 'show' }, close: { id: 'show' }, self: { id: 'day' }, shows: { id: 'go' } })[
        id
      ]!;
    expect(groupRankedRows(ranked, groupOf)).toEqual([
      { id: 'show', group: { id: 'show' }, rows: ['select', 'close'] },
      { id: 'go', group: { id: 'go' }, rows: ['shows'] },
      { id: 'day', group: { id: 'day' }, rows: ['self'] },
    ]);
  });

  it("never lets a group carry a loose match above another group's prefix match", () => {
    // Ranked: the prefix band (select, shows, self) before the loose band (close).
    const ranked = ['select', 'shows', 'self', 'close'];
    const groupOf = (id: string) =>
      ({ select: { id: 'show' }, close: { id: 'show' }, self: { id: 'day' }, shows: { id: 'go' } })[
        id
      ]!;
    const bandOf = (id: string) => (id === 'close' ? 1 : 0);
    expect(groupRankedRows(ranked, groupOf, bandOf)).toEqual([
      { id: 'show', group: { id: 'show' }, rows: ['select'] },
      { id: 'go', group: { id: 'go' }, rows: ['shows'] },
      { id: 'day', group: { id: 'day' }, rows: ['self'] },
      { id: 'show-1', group: { id: 'show' }, rows: ['close'] },
    ]);
  });

  it('returns nothing for nothing', () => {
    expect(groupRankedRows([], () => ({ id: 'x' }))).toEqual([]);
  });
});
