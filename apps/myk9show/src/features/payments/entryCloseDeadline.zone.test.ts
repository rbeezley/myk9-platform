import { describe, expect, it } from 'vitest';
import { formatEntryCloseDeadline } from './entryCloseDeadline';

describe('formatEntryCloseDeadline with an unrecognised zone', () => {
  it('degrades to the untimed day instead of throwing', () => {
    expect(
      formatEntryCloseDeadline('2026-12-19', new Date('2026-12-01T12:00:00Z'), 'Not/AZone', '17:00')
    ).toBe('Dec 19');
  });
});
