import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClassEnrichment } from './classEnrichmentCache';
import {
  CLASS_ENRICHMENT_COALESCE_MS,
  createClassEnrichmentCoalescer,
} from './classEnrichmentCoalescer';
import type { ClassRow } from './replicatedClassRow';

const row = (id: string): ClassRow => ({ id, trial_id: `t-${id}` }) as unknown as ClassRow;

function enrichmentFor(rows: ClassRow[]): ClassEnrichment {
  const result: ClassEnrichment = {
    visibility: new Map(),
    hideCounts: new Map(),
    timeLimitRules: new Map(),
    judges: new Map(),
  };
  for (const r of rows) result.hideCounts.set(String(r.id), Number(r.id.replace(/\D/g, '')) || 0);
  return result;
}

describe('createClassEnrichmentCoalescer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers a lone pass at once with its own rows', async () => {
    const resolve = vi.fn(async (rows: ClassRow[]) => enrichmentFor(rows));
    const enrich = createClassEnrichmentCoalescer(resolve, () => false);
    const result = await enrich([row('a1')]);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledWith([row('a1')]);
    expect(result.hideCounts.get('a1')).toBe(1);
  });

  it('runs one lookup over the rows of passes that arrive together', async () => {
    const resolve = vi.fn(async (rows: ClassRow[]) => enrichmentFor(rows));
    const enrich = createClassEnrichmentCoalescer(resolve, () => true);
    const first = enrich([row('a1'), row('a2')]);
    const second = enrich([row('b3')]);
    const third = enrich([row('a2'), row('c4')]);
    await vi.advanceTimersByTimeAsync(CLASS_ENRICHMENT_COALESCE_MS);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(resolve.mock.calls[0]![0].map(r => r.id).sort()).toEqual(['a1', 'a2', 'b3', 'c4']);
    for (const [pass, id] of [
      [first, 'a1'],
      [second, 'b3'],
      [third, 'c4'],
    ] as const) {
      expect((await pass).hideCounts.has(id)).toBe(true);
    }
  });

  it('does not make a pass with no rows wait', async () => {
    const resolve = vi.fn(async (rows: ClassRow[]) => enrichmentFor(rows));
    const enrich = createClassEnrichmentCoalescer(resolve, () => true);
    await enrich([]);
    expect(resolve).toHaveBeenCalledWith([]);
  });

  it('hands every waiting pass the same failure', async () => {
    const boom = new Error('lookup failed');
    const resolve = vi.fn(async () => {
      throw boom;
    });
    const enrich = createClassEnrichmentCoalescer(resolve, () => true);
    const first = enrich([row('a1')]).catch(error => error);
    const second = enrich([row('b2')]).catch(error => error);
    await vi.advanceTimersByTimeAsync(CLASS_ENRICHMENT_COALESCE_MS);
    expect(await first).toBe(boom);
    expect(await second).toBe(boom);
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('starts a new window for a pass that arrives after the flush', async () => {
    const resolve = vi.fn(async (rows: ClassRow[]) => enrichmentFor(rows));
    const enrich = createClassEnrichmentCoalescer(resolve, () => true);
    const first = enrich([row('a1')]);
    await vi.advanceTimersByTimeAsync(CLASS_ENRICHMENT_COALESCE_MS);
    await first;
    const second = enrich([row('b2')]);
    await vi.advanceTimersByTimeAsync(CLASS_ENRICHMENT_COALESCE_MS);
    await second;
    expect(resolve).toHaveBeenCalledTimes(2);
  });
});
