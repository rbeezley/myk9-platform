import { describe, expect, it } from 'vitest';
import { indexById, mergeById } from './mergeById';

interface Row {
  id: string;
  v: string;
}

// The pre-change implementation, kept as the reference for equivalence.
function legacyMerge<R>(
  next: Row[],
  current: Row[],
  merge: (replicated: Row, existing: Row | undefined) => R
): R[] {
  return next.map(replicated =>
    merge(
      replicated,
      current.find(c => c.id === replicated.id)
    )
  );
}

const merge = (replicated: Row, existing: Row | undefined) => ({
  id: replicated.id,
  v: replicated.v,
  local: existing?.v ?? null,
});

describe('mergeById', () => {
  const current: Row[] = [
    { id: 'a', v: 'a-old' },
    { id: 'b', v: 'b-old' },
    { id: 'gone', v: 'gone-old' },
    { id: 'dup', v: 'dup-first' },
    { id: 'dup', v: 'dup-second' },
  ];
  const next: Row[] = [
    { id: 'b', v: 'b-new' },
    { id: 'a', v: 'a-new' },
    { id: 'added', v: 'added-new' },
    { id: 'dup', v: 'dup-new' },
  ];

  it('matches the find-in-map result for updated, added, removed and duplicate rows', () => {
    expect(mergeById(next, current, merge)).toEqual(legacyMerge(next, current, merge));
  });

  it('keeps next order, passes undefined for added rows and drops removed rows', () => {
    const result = mergeById(next, current, merge);
    expect(result.map(r => r.id)).toEqual(['b', 'a', 'added', 'dup']);
    expect(result[2].local).toBeNull();
    expect(result.some(r => r.id === 'gone')).toBe(false);
  });

  it('uses the first duplicate id in current, like Array.find', () => {
    expect(indexById(current).get('dup')?.v).toBe('dup-first');
    expect(mergeById(next, current, merge)[3].local).toBe('dup-first');
  });

  it('handles empty inputs', () => {
    expect(mergeById([], current, merge)).toEqual([]);
    expect(mergeById(next, [], merge).every(r => r.local === null)).toBe(true);
  });
});
