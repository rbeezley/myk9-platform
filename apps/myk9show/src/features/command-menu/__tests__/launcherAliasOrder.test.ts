import { describe, expect, it } from 'vitest';
import { rankLauncherRows, type SearchableRow } from '@/features/command-menu/launcherModel';
import { buildShowToolsCatalogue } from '@/features/actions/showToolsCatalogue';

/**
 * Order inside a typed search (MYK9-3316): a label that holds the query, then an alias that is the
 * query, then letters in order. Kept in its own file so the policy is one commit to keep or drop.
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

describe("a secretary's exact alias outranks letters that merely appear in order", () => {
  it.each([
    ['owe', 'Unpaid entries'],
    ['cap', 'Entry limits (judge limits)'],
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

  it('keeps a label that starts with the query above everything', () => {
    const pair: SearchableRow[] = [
      { id: 'alias', label: 'Entry limits', kind: 'action', keywords: ['pay'] },
      { id: 'prefix', label: 'Payments', kind: 'navigation', keywords: [] },
    ];
    expect(rankLauncherRows(pair, 'pay').map(row => row.id)).toEqual(['prefix', 'alias']);
  });

  it('still finds a row by letters in order when nothing matches more exactly', () => {
    expect(labels('entry payment').length).toBeGreaterThan(0);
  });
});
