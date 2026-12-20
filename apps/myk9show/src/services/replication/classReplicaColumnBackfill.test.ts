import { afterEach, describe, expect, it, vi } from 'vitest';

import { CLASS_REPLICA_COLUMNS_VERSION, classColumnsBackfill } from './classReplicaColumnBackfill';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('classColumnsBackfill (MYK9-3294)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('owes each scope once until it settles', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    expect(classColumnsBackfill.owed('')).toBe(true);
    classColumnsBackfill.settle('');
    expect(classColumnsBackfill.owed('')).toBe(false);
    expect(classColumnsBackfill.owed('trial-1')).toBe(true);
  });

  it('owes every scope again after the version changes', () => {
    vi.stubGlobal(
      'localStorage',
      memoryStorage({
        'myk9:classReplicaColumns': JSON.stringify({ version: 'older', scopes: ['', 't1'] }),
      })
    );
    expect(classColumnsBackfill.owed('t1')).toBe(true);
    classColumnsBackfill.settle('t1');
    expect(JSON.parse(localStorage.getItem('myk9:classReplicaColumns')!)).toEqual({
      version: CLASS_REPLICA_COLUMNS_VERSION,
      scopes: ['t1'],
    });
  });

  it('treats an unreadable marker as owed', () => {
    vi.stubGlobal('localStorage', memoryStorage({ 'myk9:classReplicaColumns': '{oops' }));
    expect(classColumnsBackfill.owed('')).toBe(true);
  });
});
