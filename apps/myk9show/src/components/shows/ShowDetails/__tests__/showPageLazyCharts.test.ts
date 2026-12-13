import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// MYK9-2999: the show page's static import graph must not reach the charts library, or the page
// cannot mount until recharts has downloaded (slow on 4G). The chart-bearing tabs load on demand.
const read = (rel: string) => readFileSync(resolve(__dirname, '../../../..', rel), 'utf8');

describe('show page keeps the charts library out of its static imports', () => {
  it('ShowExhibitorView loads ShowResultsTab on demand', () => {
    const src = read('components/shows/ShowDetails/ShowExhibitorView.tsx');
    expect(src).not.toMatch(/^import[^;]*from '@\/components\/results\/ShowResultsTab'/m);
    expect(src).toMatch(/import\('@\/components\/results\/ShowResultsTab'\)/);
  });

  it('ShowResultsTab loads the stats sub-tabs on demand', () => {
    const src = read('components/results/ShowResultsTab.tsx');
    expect(src).not.toMatch(
      /^import[^;]*from '@\/components\/analytics\/(Show|Judge)StatsSubTab'/m
    );
    expect(src).toMatch(/import\('@\/components\/analytics\/ShowStatsSubTab'\)/);
    expect(src).toMatch(/import\('@\/components\/analytics\/JudgeStatsSubTab'\)/);
  });
});
