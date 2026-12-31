import { describe, expect, it } from 'vitest';
import { mergeEntryChanges } from './notificationChangesRead';

const row = (id: string, class_id: string, updated_at: string) => ({ id, class_id, updated_at });
const base = {
  classes: [{ id: 'class-1' }],
  entries: [row('a', 'class-1', '2026-06-19T15:00:00+00:00')],
  since: { 'show-1': '2026-06-19T15:00:00+00:00' },
};

describe('mergeEntryChanges (MYK9-3862)', () => {
  it('replaces and adds rows of held classes and moves the mark forward', () => {
    const next = mergeEntryChanges(
      base,
      [
        row('a', 'class-1', '2026-06-19T15:01:00+00:00'),
        row('b', 'class-1', '2026-06-19T15:02:00+00:00'),
        row('c', 'class-2', '2026-06-19T15:00:30+00:00'),
      ],
      'show-1',
      new Set(['class-1'])
    );

    expect(next.entries.map(entry => (entry as { id: string }).id)).toEqual(['a', 'b']);
    expect(next.since?.['show-1']).toBe('2026-06-19T15:02:00.000Z');
  });

  it('drops a row that moved to a class the monitor does not hold', () => {
    const next = mergeEntryChanges(
      base,
      [row('a', 'class-2', '2026-06-19T15:01:00+00:00')],
      'show-1',
      new Set(['class-1'])
    );

    expect(next.entries).toEqual([]);
  });

  it('leaves a class that was not asked for alone, and asks for its change again', () => {
    const next = mergeEntryChanges(
      { ...base, classes: [{ id: 'class-1' }, { id: 'class-2' }] },
      [
        row('a', 'class-1', '2026-06-19T15:05:00+00:00'),
        row('b', 'class-2', '2026-06-19T15:01:00+00:00'),
      ],
      'show-1',
      new Set(['class-1'])
    );

    expect(next.entries.map(entry => (entry as { id: string }).id)).toEqual(['a']);
    expect(next.since?.['show-1']).toBe('2026-06-19T15:01:00.000Z');
  });

  it('never replaces a newer held row with an older answer', () => {
    const next = mergeEntryChanges(
      base,
      [row('a', 'class-1', '2026-06-19T14:00:00+00:00')],
      'show-1',
      new Set(['class-1'])
    );

    expect(next.entries).toEqual(base.entries);
    expect(next.since?.['show-1']).toBe(base.since['show-1']);
  });
});
