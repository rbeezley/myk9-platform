import { describe, expect, it } from 'vitest';
import {
  entryPhaseFromFacts,
  needsEntryPhaseRefresh,
  showEntryDrawFactsFromRow,
} from './showEntryDrawPhase';

describe('showEntryDrawFactsFromRow', () => {
  it('reads the method and the draw-ran time', () => {
    expect(
      showEntryDrawFactsFromRow({ entry_method: 'random_draw', entry_draw_ran_at: null })
    ).toEqual({ entryMethod: 'random_draw', entryDrawRanAt: null });
    expect(
      showEntryDrawFactsFromRow({
        entry_method: 'random_draw',
        entry_draw_ran_at: '2026-12-15T10:00:00+00:00',
      })
    ).toEqual({ entryMethod: 'random_draw', entryDrawRanAt: '2026-12-15T10:00:00+00:00' });
  });

  it('leaves out columns the row does not carry', () => {
    expect(showEntryDrawFactsFromRow({ name: 'Old row' })).toEqual({});
  });
});

describe('entryPhaseFromFacts', () => {
  it('is random_draw only while a draw show has not run its draw', () => {
    expect(entryPhaseFromFacts({ entryMethod: 'random_draw', entryDrawRanAt: null })).toBe(
      'random_draw'
    );
    expect(
      entryPhaseFromFacts({ entryMethod: 'random_draw', entryDrawRanAt: '2026-12-15T10:00:00Z' })
    ).toBe('first_received');
    expect(entryPhaseFromFacts({ entryMethod: 'first_received', entryDrawRanAt: null })).toBe(
      'first_received'
    );
  });

  it('is unknown for a copy read before the method column reached the app', () => {
    expect(entryPhaseFromFacts({})).toBeNull();
  });

  it('refuses a draw show whose copy cannot yet say the draw ran', () => {
    expect(entryPhaseFromFacts({ entryMethod: 'random_draw' })).toBe('random_draw');
  });
});

describe('needsEntryPhaseRefresh', () => {
  it('asks for one full sync while any held show lacks the method', () => {
    expect(needsEntryPhaseRefresh([{ entryMethod: 'first_received' }, {}])).toBe(true);
    expect(needsEntryPhaseRefresh([{ entryMethod: 'first_received' }])).toBe(false);
    expect(needsEntryPhaseRefresh([])).toBe(false);
    expect(needsEntryPhaseRefresh([{ _localOnly: true }])).toBe(false);
  });
});
