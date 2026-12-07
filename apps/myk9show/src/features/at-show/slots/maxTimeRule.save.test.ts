/**
 * MYK9-2866: the online lookup in maxTimeRangeForClass saves the rule it finds on the class, and
 * offline with no current rule still refuses instead of guessing.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { get, save, resolve } = vi.hoisted(() => ({
  get: vi.fn(),
  save: vi.fn(),
  resolve: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { get, saveLocalTimeLimitRule: save },
}));
vi.mock('@/services/replication/resolveClassTimeLimitRules', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication/resolveClassTimeLimitRules')>()),
  resolveTimeLimitRulesForClassRows: resolve,
}));
vi.mock('../useLiveClasses', () => ({ useLiveClasses: vi.fn() }));

import { maxTimeRangeForClass } from './maxTimeRule';

const fixedRule = { fixed: 180, forElement: 'Container', forLevel: 'Novice' };
const staleClass = {
  trialId: 't1',
  element: 'Container',
  level: 'Novice',
  timeLimitRule: { fixed: 240, forElement: 'Container', forLevel: 'Advanced' },
};

describe('maxTimeRangeForClass saves the rule it finds (MYK9-2866)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('navigator', { onLine: true });
    save.mockResolvedValue(true);
  });

  it.each([
    ['stale rule', staleClass],
    ['uncached rule', { ...staleClass, timeLimitRule: undefined }],
  ])('saves the looked-up rule for a class with a %s', async (_name, cls) => {
    get.mockResolvedValue(cls);
    resolve.mockResolvedValue(new Map([['c1', fixedRule]]));

    expect(await maxTimeRangeForClass('c1')).toMatchObject({ fixed: 180 });
    expect(save).toHaveBeenCalledWith('c1', fixedRule);
  });

  it('still answers when the save fails', async () => {
    get.mockResolvedValue(staleClass);
    resolve.mockResolvedValue(new Map([['c1', fixedRule]]));
    save.mockRejectedValue(new Error('idb'));

    expect(await maxTimeRangeForClass('c1')).toMatchObject({ fixed: 180 });
  });

  it('keeps today’s behaviour offline and writes nothing for a current rule', async () => {
    get.mockResolvedValue(staleClass);
    vi.stubGlobal('navigator', { onLine: false });
    expect(await maxTimeRangeForClass('c1')).toBe('unknown-offline');

    get.mockResolvedValue({ ...staleClass, timeLimitRule: fixedRule });
    expect(await maxTimeRangeForClass('c1')).toMatchObject({ fixed: 180 });
    expect(save).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
  });
});
