import { describe, expect, it } from 'vitest';
import { rankLauncherRows, type SearchableRow } from '@/features/command-menu/launcherModel';
import { buildShowToolsCatalogue } from '@/features/actions/showToolsCatalogue';

/**
 * Order inside a typed search (MYK9-3316): a label that holds the query, then an alias that is the
 * query, then word by word. Kept in its own file so the policy is one commit to keep or drop.
 */

const rows: SearchableRow[] = buildShowToolsCatalogue(
  'show-1',
  { showHome: true, shellMounted: true },
  { canOperateShow: true, showStarted: true }
).map(action => ({
  id: action.id,
  label: action.label,
  kind: 'action' as const,
  keywords: [...(action.aliases ?? []), ...(action.description ? [action.description] : [])],
}));

const labels = (query: string) =>
  rankLauncherRows(rows, query, Number.POSITIVE_INFINITY).map(row => row.label);

describe("a secretary's exact alias outranks a looser match", () => {
  it.each([
    ['owe', 'Unpaid entries'],
    ['cap', 'Daily limits per judge'],
    ['paper', 'Add entry'],
  ])('%s opens %s first', (query, expected) => {
    expect(labels(query)[0]).toBe(expected);
  });

  it('still ranks a label that holds the query above an alias that equals it', () => {
    const pair: SearchableRow[] = [
      { id: 'alias', label: 'Unpaid entries', kind: 'action', keywords: ['fees'] },
      { id: 'title', label: 'Entry fees', kind: 'action', keywords: [] },
    ];
    expect(rankLauncherRows(pair, 'fees').map(row => row.id)).toEqual(['title', 'alias']);
  });

  // Every word the issue listed, against the real catalogue (MYK9-3425).
  it.each([
    ['delete class', 'Edit multiple classes'],
    ['record payment', 'Unpaid entries'],
    ['check payment', 'Unpaid entries'],
    ['change judge', 'Edit multiple classes'],
    ['change handler', 'Entry forms'],
    ['closing date', 'Edit show'],
    ['edit show details', 'Edit show'],
    ['setup show', 'Edit show'],
    ['set up show', 'Edit show'],
    ['assign judges', 'Edit multiple classes'],
    // Words from second lines the shorter menu dropped (MYK9-3660).
    ['open spots', 'Waitlist'],
    ['armband', 'Armband labels'],
    ['entry codes', 'Access codes'],
    ['policies', 'Edit show'],
    ['confirmation', 'Entry forms'],
    ['judge book', 'Score sheets'],
    ['passcode', 'Access codes'],
    ['print run order', 'Run order (check-in sheet)'],
  ])('%s opens %s first', (query, expected) => {
    expect(labels(query)[0]).toBe(expected);
  });

  // Plurals, punctuation and run-together spellings (MYK9-3425 review).
  it.each([
    ['add entries', 'Add entry'],
    ['add trials', 'Add trial'],
    ['waitlists', 'Waitlist'],
    ['wait list', 'Waitlist'],
    ['scratches', 'Pulls'],
    ['change handlers', 'Entry forms'],
    ['e-mail exhibitors', 'Send a message'],
    ['to-do', 'Tasks and notes'],
    ["judge's book", 'Score sheets'],
    ["this show's messages", 'Messages'],
    ['selfcheckin', 'Self check-in'],
    ['qrcode', 'Self check-in'],
    ['mark as paid', 'Unpaid entries'],
    ['add judge', 'Add or manage judges'],
    ['add a judge', 'Add or manage judges'],
    ['add official', 'Add or manage judges'],
    ['enter a dog', 'Add entry'],
    ['set entry fees', 'Entry fees'],
    ['add note', 'Tasks and notes'],
    ['add reminder', 'Tasks and notes'],
    ['finance', 'Financial report'],
    ['amount due', 'Unpaid entries'],
    ['entry list', 'Entry forms'],
    ['deadline', 'Edit show'],
    ['close entries', 'Edit show'],
    ['email entrants', 'Send a message'],
    ['change class', 'Edit multiple classes'],
    ['walk-in', 'Add entry'],
    ['walkin', 'Add entry'],
    ['judge-codes', 'Access codes'],
    ['class-fees', 'Entry fees'],
    ['check ins', 'Check-in desk'],
    ['to dos', 'Tasks and notes'],
  ])('%s still lists %s', (query, expected) => {
    expect(labels(query).slice(0, 3)).toContain(expected);
  });

  // Nothing here answers these, so nothing is better than a guess. "draw" has its own row on a
  // random-draw show only (MYK9-3423).
  it.each(['delete trial', 'draw', 'catalog', 'submit results'])(
    '%s lists no unrelated tool',
    query => {
      expect(labels(query)).toEqual([]);
    }
  );

  it('keeps a label that starts with the query above everything', () => {
    const pair: SearchableRow[] = [
      { id: 'alias', label: 'Entry limits', kind: 'action', keywords: ['pay'] },
      { id: 'prefix', label: 'Payments', kind: 'navigation', keywords: [] },
    ];
    expect(rankLauncherRows(pair, 'pay').map(row => row.id)).toEqual(['prefix', 'alias']);
  });

  it('still finds a row word by word when nothing matches more exactly', () => {
    expect(labels('entry payment')).toContain('Unpaid entries');
  });
});
