import { describe, expect, it } from 'vitest';
import { downloadFollowUpDelayMs } from './replicationSyncFormatters';

describe('downloadFollowUpDelayMs (MYK9-3198)', () => {
  it('stays between the base wait and the base plus the jitter', () => {
    expect(downloadFollowUpDelayMs(() => 0)).toBe(10_000);
    expect(downloadFollowUpDelayMs(() => 0.5)).toBe(15_000);
    expect(downloadFollowUpDelayMs(() => 0.999999)).toBeLessThan(20_000);
  });
});
