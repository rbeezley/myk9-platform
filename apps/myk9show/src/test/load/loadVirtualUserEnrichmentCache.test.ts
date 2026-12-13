import { describe, expect, it } from 'vitest';
import { EnrichmentCache } from './loadVirtualUserEnrichmentCache';

describe('EnrichmentCache assignment deduplication (MYK9-3035)', () => {
  it('keeps deduplicating a repeated assignment whose show is unknown', () => {
    const cache = new EnrichmentCache();
    const row = { id: 'a1', updated_at: '2026-10-01T11:00:00Z' };

    const start = cache.startedGeneration;
    cache.noteAssignments([row]);
    const afterFirst = cache.startedGeneration;
    expect(afterFirst).toBe(start + 1);

    cache.noteAssignments([row]);
    expect(cache.startedGeneration).toBe(afterFirst);

    cache.noteAssignments([{ ...row, updated_at: '2026-10-01T12:00:00Z' }]);
    expect(cache.startedGeneration).toBe(afterFirst + 1);
  });
});
