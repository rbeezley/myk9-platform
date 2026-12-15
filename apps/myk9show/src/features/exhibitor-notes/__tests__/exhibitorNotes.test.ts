import { beforeEach, describe, expect, it, vi } from 'vitest';

const rangeMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/supabaseClient', () => {
  const builder = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    range: rangeMock,
  };
  return { supabase: { from: () => builder } };
});

import { fetchShowExhibitorNotes, NOTE_PAGE_SIZE, notesByPerson } from '../exhibitorNotes';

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

describe('fetchShowExhibitorNotes (MYK9-3095)', () => {
  beforeEach(() => {
    rangeMock.mockReset();
  });

  it('reads past the 1,000-row API cap, page by page', async () => {
    const fullPage = Array.from({ length: NOTE_PAGE_SIZE }, (_, i) => ({
      person_id: `p${i}`,
      note: `note ${i}`,
      updated_at: '2026-12-01T10:00:00Z',
    }));
    rangeMock.mockResolvedValueOnce({ data: fullPage, error: null }).mockResolvedValueOnce({
      data: [{ person_id: 'last', note: 'late one', updated_at: '2026-12-02T10:00:00Z' }],
      error: null,
    });

    const notes = await fetchShowExhibitorNotes('show-1');

    expect(rangeMock).toHaveBeenNthCalledWith(1, 0, NOTE_PAGE_SIZE - 1);
    expect(rangeMock).toHaveBeenNthCalledWith(2, NOTE_PAGE_SIZE, 2 * NOTE_PAGE_SIZE - 1);
    expect(notes.size).toBe(NOTE_PAGE_SIZE + 1);
    expect(notes.get('last')?.note).toBe('late one');
  });
});
