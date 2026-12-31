import { describe, expect, it } from 'vitest';
import { countShowTotals, formatShowTotals } from './showTotals';

const entry = (over: Record<string, unknown> = {}) => ({
  entry_status: 'confirmed',
  dog_id: 'd1',
  handler_id: 'p1',
  dog: { owner: { id: 'o1' } },
  ...over,
});

describe('countShowTotals', () => {
  it('counts each dog and person once across their entries', () => {
    expect(countShowTotals([entry(), entry(), entry({ dog_id: 'd2' })])).toEqual({
      entries: 3,
      dogs: 2,
      people: 1,
    });
  });

  it('counts the owner when no handler is linked', () => {
    expect(countShowTotals([entry(), entry({ dog_id: 'd2', handler_id: null })]).people).toBe(2);
  });

  it('leaves out entries that are not in the show', () => {
    const out = [
      null,
      'no-status',
      'draft',
      'not_accepted',
      'moved',
      'withdrawn',
      'scratched',
      'waitlisted',
      'promotion-expired',
    ].map(entry_status => entry({ entry_status }));
    expect(countShowTotals([...out, entry({ deleted_at: '2026-12-01' })])).toEqual({
      entries: 0,
      dogs: 0,
      people: 0,
    });
  });

  it('still counts a dog marked absent or pulled', () => {
    expect(countShowTotals([entry({ entry_status: 'absent' })]).entries).toBe(1);
    expect(countShowTotals([entry({ check_in_status: 'pulled' })]).entries).toBe(1);
  });

  it('words one and many', () => {
    expect(formatShowTotals({ entries: 1, dogs: 1, people: 1 })).toBe('1 entry · 1 dog · 1 person');
    expect(formatShowTotals({ entries: 212, dogs: 84, people: 51 })).toBe(
      '212 entries · 84 dogs · 51 people'
    );
  });
});
