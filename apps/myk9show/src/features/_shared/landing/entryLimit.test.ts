import { describe, expect, it } from 'vitest';
import { formatEntryLimit } from './entryLimit';

describe('formatEntryLimit', () => {
  it('points at the daily limits when there is no show-wide limit', () => {
    expect(formatEntryLimit(null)).toBe('Limits apply per day');
  });

  it('names the entry limit when one is set', () => {
    expect(formatEntryLimit(360)).toBe('360 entries');
    expect(formatEntryLimit(1)).toBe('1 entry');
  });
});
