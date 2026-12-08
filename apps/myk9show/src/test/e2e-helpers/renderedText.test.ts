import { describe, expect, it } from 'vitest';
import { cleanLines, linesFromRead, upsertScreen, type RenderedTextRecord } from './renderedText';

describe('rendered text record', () => {
  it('cleans, de-duplicates and sorts lines', () => {
    expect(cleanLines(['  Show   Desk ', '', 'Entries', 'Show Desk'])).toEqual([
      'Entries',
      'Show Desk',
    ]);
  });

  it('replaces a screen visited twice and keeps the record sorted', () => {
    const start: RenderedTextRecord = { version: 1, screens: [] };
    const once = upsertScreen(start, { screen: 'reports', role: 'secretary', lines: ['Old'] });
    const twice = upsertScreen(once, { screen: 'reports', role: 'secretary', lines: ['New'] });
    const both = upsertScreen(twice, { screen: 'dashboard', role: 'secretary', lines: ['Hi'] });
    expect(both.screens.map(s => [s.screen, s.lines])).toEqual([
      ['dashboard', ['Hi']],
      ['reports', ['New']],
    ]);
  });
});

describe('linesFromRead', () => {
  it('hands back what a found scope held', () => {
    expect(linesFromRead({ found: true, out: ['Edit Club'] }, '[role="dialog"]')).toEqual([
      'Edit Club',
    ]);
  });

  it('fails when the scope matched nothing, instead of reading the page behind it', () => {
    expect(() => linesFromRead({ found: false, out: [] }, '[role="dialog"]')).toThrow(
      /matches the scope/
    );
  });
});
