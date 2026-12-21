import { describe, expect, it } from 'vitest';

import { getJudgeDayHref, judgeDayKeyFromHash } from './resultsTabRoutes';

describe('judge-day links (MYK9-3254)', () => {
  it('links to one judge day on Finish and reads the same key back from the hash', () => {
    const href = getJudgeDayHref('show 1', 'judge:abc|2026-10-10');
    expect(href).toBe('/shows/show%201/results#judge-day-judge%3Aabc%7C2026-10-10');
    expect(judgeDayKeyFromHash(href.slice(href.indexOf('#')))).toBe('judge:abc|2026-10-10');
  });

  it('names no judge day for the list anchor, an empty key, or a bad escape', () => {
    expect(judgeDayKeyFromHash('#judge-days')).toBeNull();
    expect(judgeDayKeyFromHash('')).toBeNull();
    expect(judgeDayKeyFromHash('#judge-day-')).toBeNull();
    expect(judgeDayKeyFromHash('#judge-day-%E0%A4%A')).toBeNull();
  });
});
