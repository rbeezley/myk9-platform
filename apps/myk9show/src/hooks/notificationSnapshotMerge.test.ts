import { mergeClassSnapshot, mergeShowSnapshot } from './notificationSnapshotMerge';

const cls = (id: string, showId: string, status = 'Not Started') => ({
  id,
  status,
  trial: { show_id: showId },
});
const ent = (id: string, classId: string) => ({ id, class_id: classId });

const base = {
  startedAt: 5,
  classes: [cls('c1', 's1'), cls('c2', 's1'), cls('c3', 's2')],
  entries: [ent('e1', 'c1'), ent('e2', 'c2'), ent('e3', 'c3')],
};

describe('mergeClassSnapshot (MYK9-3205)', () => {
  it('replaces only the named class and its entries, leaving other classes and shows alone', () => {
    const merged = mergeClassSnapshot(
      base,
      { classes: [cls('c1', 's1', 'in_progress')], entries: [ent('e1', 'c1'), ent('e9', 'c1')] },
      new Set(['c1']),
      's1'
    );
    expect(merged?.startedAt).toBe(5);
    expect(merged?.classes).toContainEqual(cls('c1', 's1', 'in_progress'));
    expect(merged?.classes).toContainEqual(cls('c2', 's1'));
    expect(merged?.classes).toContainEqual(cls('c3', 's2'));
    expect(merged?.entries.map(e => (e as { id: string }).id).sort()).toEqual([
      'e1',
      'e2',
      'e3',
      'e9',
    ]);
  });

  it('drops an entry that left the class', () => {
    const merged = mergeClassSnapshot(
      base,
      { classes: [cls('c1', 's1')], entries: [] },
      new Set(['c1']),
      's1'
    );
    expect(merged?.entries.map(e => (e as { id: string }).id)).toEqual(['e2', 'e3']);
  });

  it('refuses a read that lost a requested class, or names a class the base never saw', () => {
    expect(
      mergeClassSnapshot(base, { classes: [], entries: [] }, new Set(['c1']), 's1')
    ).toBeNull();
    expect(
      mergeClassSnapshot(base, { classes: [cls('new', 's1')], entries: [] }, new Set(['new']), 's1')
    ).toBeNull();
  });

  it('refuses a class that now belongs to another show', () => {
    expect(
      mergeClassSnapshot(base, { classes: [cls('c1', 's2')], entries: [] }, new Set(['c1']), 's1')
    ).toBeNull();
  });
});

describe('mergeShowSnapshot', () => {
  it('replaces everything of one show, dropping removed classes and their entries', () => {
    const merged = mergeShowSnapshot(
      base,
      { classes: [cls('c2', 's1')], entries: [ent('e2', 'c2')] },
      's1'
    );
    expect(merged.classes.map(c => (c as { id: string }).id).sort()).toEqual(['c2', 'c3']);
    expect(merged.entries.map(e => (e as { id: string }).id).sort()).toEqual(['e2', 'e3']);
  });

  it('does not hold a class twice when it moved in from another monitored show', () => {
    const merged = mergeShowSnapshot(
      base,
      { classes: [cls('c3', 's1')], entries: [ent('e3', 'c3')] },
      's1'
    );
    expect(merged.classes.filter(c => (c as { id: string }).id === 'c3')).toHaveLength(1);
    expect(merged.entries.filter(e => (e as { id: string }).id === 'e3')).toHaveLength(1);
  });
});
