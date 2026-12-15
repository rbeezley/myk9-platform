import { describe, expect, it } from 'vitest';
import { notesByPerson } from '../exhibitorNotes';

describe('notesByPerson (MYK9-3095)', () => {
  it('keeps the newest note per person, as after a person merge', () => {
    const notes = notesByPerson([
      { person_id: 'p1', note: 'old', updated_at: '2026-12-01T10:00:00Z' },
      { person_id: 'p1', note: 'new', updated_at: '2026-12-02T10:00:00Z' },
      { person_id: 'p2', note: 'other', updated_at: '2026-12-01T09:00:00Z' },
    ]);

    expect(notes.get('p1')).toEqual({ note: 'new', updatedAt: '2026-12-02T10:00:00Z' });
    expect(notes.get('p2')?.note).toBe('other');
  });
});
