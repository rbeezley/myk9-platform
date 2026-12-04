import { describe, expect, it } from 'vitest';
import {
  deriveResultsNextAction,
  deriveResultsPhase,
  type ResultsClassState,
} from './resultsNextAction';

const base: ResultsClassState = {
  classStatus: 'Scheduled',
  expectedCount: 8,
  scoredCount: 0,
  releasedAt: null,
  paperworkPrinted: false,
};

const state = (overrides: Partial<ResultsClassState>): ResultsClassState => ({
  ...base,
  ...overrides,
});

describe('deriveResultsNextAction', () => {
  it('a complete class whose release state is unknown offers no Release and is not "needs me"', () => {
    const unknown = state({ scoredCount: 8, releasedAt: undefined });
    expect(deriveResultsPhase(unknown)).toBe('release-unknown');
    expect(deriveResultsNextAction(unknown).kind).toBe('none');
    expect(deriveResultsPhase(state({ scoredCount: 8, releasedAt: null }))).toBe(
      'ready-to-release'
    );
  });

  it('not started: links to Overview', () => {
    expect(deriveResultsPhase(base)).toBe('not-started');
    expect(deriveResultsNextAction(base)).toEqual({ kind: 'overview', label: 'Show Desk' });
  });

  it('in the ring: links to Overview, by status or by a partial score count', () => {
    expect(deriveResultsPhase(state({ classStatus: 'In Progress' }))).toBe('in-ring');
    expect(deriveResultsPhase(state({ scoredCount: 3 }))).toBe('in-ring');
    expect(deriveResultsNextAction(state({ scoredCount: 3 })).kind).toBe('overview');
  });

  it('complete and unreleased: Release', () => {
    const complete = state({ classStatus: 'Completed', scoredCount: 8 });
    expect(deriveResultsPhase(complete)).toBe('ready-to-release');
    expect(deriveResultsNextAction(complete)).toEqual({ kind: 'release', label: 'Post' });
  });

  it('a class marked Completed with a dog still unscored is not complete', () => {
    const early = state({ classStatus: 'Completed', scoredCount: 7 });
    expect(deriveResultsPhase(early)).toBe('in-ring');
    expect(deriveResultsNextAction(early).kind).toBe('overview');
  });

  it('every dog scored counts as complete even while the stored status lags', () => {
    expect(deriveResultsPhase(state({ classStatus: 'In Progress', scoredCount: 8 }))).toBe(
      'ready-to-release'
    );
  });

  it('released but not printed: Print; unreadable print history is not printed', () => {
    const released = state({ scoredCount: 8, releasedAt: '2026-10-10T18:00:00Z' });
    expect(deriveResultsPhase(released)).toBe('released');
    expect(deriveResultsNextAction(released)).toEqual({ kind: 'print', label: 'Print' });
    expect(deriveResultsPhase({ ...released, paperworkPrinted: null })).toBe('released');
  });

  it('released and printed, judge not yet initialed and their day over: Initials', () => {
    const waiting = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: true,
      judgeSignedOffAt: null,
    });
    expect(deriveResultsPhase(waiting)).toBe('needs-initials');
    expect(deriveResultsNextAction(waiting)).toEqual({ kind: 'initials', label: 'Initials' });
  });

  it('does not ask for initials while the judge still has a class to run that day', () => {
    const open = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: true,
      judgeSignedOffAt: null,
      judgeDayOpen: true,
    });
    expect(deriveResultsPhase(open)).toBe('done');
    expect(deriveResultsNextAction(open).kind).toBe('none');
  });

  it('initialed (or sign-off not tracked) and printed: Done', () => {
    const printed = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: true,
    });
    expect(deriveResultsPhase({ ...printed, judgeSignedOffAt: '2026-10-10T21:00:00Z' })).toBe(
      'done'
    );
    expect(deriveResultsPhase(printed)).toBe('done');
  });

  it('initials come after the print, not before it', () => {
    const unprinted = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: false,
      judgeSignedOffAt: null,
    });
    expect(deriveResultsPhase(unprinted)).toBe('released');
  });

  it('released and printed: Done', () => {
    const done = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: true,
    });
    expect(deriveResultsPhase(done)).toBe('done');
    expect(deriveResultsNextAction(done)).toEqual({ kind: 'none', label: 'Done' });
  });

  it('a stored check lets the class through; a missing one holds it at Needs checking', () => {
    const complete = state({ scoredCount: 8 });
    expect(deriveResultsPhase({ ...complete, verifiedAt: null })).toBe('needs-checking');
    expect(deriveResultsNextAction({ ...complete, verifiedAt: null }).kind).toBe('verify');
    expect(deriveResultsPhase({ ...complete, verifiedAt: '2026-10-10T17:00:00Z' })).toBe(
      'ready-to-release'
    );
  });

  it('released but not checked (undone, or cleared by a correction): back to Check scores', () => {
    const released = state({
      scoredCount: 8,
      releasedAt: '2026-10-10T18:00:00Z',
      paperworkPrinted: true,
      verifiedAt: null,
    });
    expect(deriveResultsPhase(released)).toBe('needs-checking');
    expect(deriveResultsNextAction(released)).toEqual({ kind: 'verify', label: 'Check scores' });
    expect(deriveResultsPhase({ ...released, verifiedAt: '2026-10-10T19:00:00Z' })).toBe('done');
    expect(deriveResultsPhase({ ...released, releasedAt: undefined })).toBe('release-unknown');
  });

  it('cancelled: nothing to do, even when it carries a stale release stamp', () => {
    const cancelled = state({ classStatus: 'Cancelled', releasedAt: '2026-10-10T18:00:00Z' });
    expect(deriveResultsPhase(cancelled)).toBe('cancelled');
    expect(deriveResultsNextAction(cancelled).kind).toBe('none');
  });

  it('pulled-only class (no dog expected to run): nothing to release', () => {
    const pulledOnly = state({ classStatus: 'Completed', expectedCount: 0, scoredCount: 0 });
    expect(deriveResultsPhase(pulledOnly)).toBe('no-dogs');
    expect(deriveResultsNextAction(pulledOnly).kind).toBe('none');
  });

  it('reads legacy status spellings', () => {
    expect(deriveResultsPhase(state({ classStatus: 'in_progress' }))).toBe('in-ring');
    expect(deriveResultsPhase(state({ classStatus: undefined }))).toBe('not-started');
  });

  it('part 2 seam: a tracked, missing verification holds the class at Needs checking', () => {
    const complete = state({ scoredCount: 8 });
    expect(deriveResultsPhase({ ...complete, verifiedAt: null })).toBe('needs-checking');
    expect(deriveResultsNextAction({ ...complete, verifiedAt: null }).kind).toBe('verify');
    expect(deriveResultsPhase({ ...complete, verifiedAt: '2026-10-10T17:00:00Z' })).toBe(
      'ready-to-release'
    );
  });
});

describe('a tie for a ribbon (MYK9-1473)', () => {
  const complete = state({
    classStatus: 'Completed',
    scoredCount: 8,
    releasedAt: null,
    verifiedAt: null,
  });

  it('asks for the coin flip instead of the check', () => {
    const tied = { ...complete, coinFlipPending: true };
    expect(deriveResultsPhase(tied)).toBe('needs-coin-flip');
    expect(deriveResultsNextAction(tied)).toEqual({
      kind: 'coin-flip',
      label: 'Record coin flip',
    });
  });

  it('keeps asking for the check when no tie is known', () => {
    expect(deriveResultsPhase(complete)).toBe('needs-checking');
    expect(deriveResultsPhase({ ...complete, coinFlipPending: false })).toBe('needs-checking');
    expect(deriveResultsNextAction(complete).kind).toBe('verify');
  });

  it('never asks a checked class for a flip, and never before the class is complete', () => {
    expect(
      deriveResultsPhase({
        ...complete,
        verifiedAt: '2026-10-10T21:15:00.000Z',
        coinFlipPending: true,
      })
    ).toBe('ready-to-release');
    expect(deriveResultsPhase({ ...complete, scoredCount: 7, coinFlipPending: true })).toBe(
      'in-ring'
    );
  });
});
