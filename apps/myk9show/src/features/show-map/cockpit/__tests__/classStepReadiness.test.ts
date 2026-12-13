import { describe, expect, it } from 'vitest';

import { PRINT_BUNDLE_ID, type ClassStep } from '../classStepBarModel';
import type { SecretaryCockpitClassEntry } from '../cockpitClassEntries';
import { classMilestone } from '../classStepGuidance';
import {
  hasClassNotBegun,
  isClassReadyForShowDay,
  noEntriesFix,
  type ClassReadinessFacts,
} from '../classStepReadiness';

const NOT_BEGUN: ClassReadinessFacts = {
  lifecycle: 'not-started',
  entryCount: 6,
  scoredCount: 0,
  runListCount: 6,
  entries: [],
};

const bundle = (state: ClassStep['state'], extra: Partial<ClassStep> = {}): ClassStep => ({
  id: PRINT_BUNDLE_ID,
  label: 'Print paperwork',
  state,
  ...extra,
});

describe('hasClassNotBegun (MYK9-2982)', () => {
  it('is true with a not-started lifecycle, known counts and nothing scored', () => {
    expect(hasClassNotBegun(NOT_BEGUN)).toBe(true);
  });

  it.each<[string, Partial<ClassReadinessFacts>]>([
    ['no entry is expected (all pending)', { entryCount: 0, runListCount: 3 }],
    ['a dog pending acceptance (run list ahead of expected)', { runListCount: 7 }],
    ['an unknown run list', { runListCount: null }],
    ['entries not read', { entries: undefined }],
    ['entries cut off by the preview cap', { entriesHidden: 3 }],
    ['a dog in the ring', { entries: [{ state: 'in-ring' } as SecretaryCockpitClassEntry] }],
    ['the lifecycle is unknown', { lifecycle: null }],
    ['the lifecycle is missing', { lifecycle: undefined }],
    ['the class is in progress', { lifecycle: 'in-progress' }],
    ['the class is complete', { lifecycle: 'complete' }],
    ['the entry count is unknown', { entryCount: null }],
    ['the scored count is unknown', { scoredCount: null }],
    ['a dog is scored', { scoredCount: 1 }],
    ['an actual start is recorded', { actualStart: '2026-07-20T14:00:00Z' }],
    ['an actual finish is recorded', { actualFinish: '2026-07-20T15:00:00Z' }],
    ['a wrap-up status is set', { wrapUpStatus: 'needs_judge_signature' }],
    ['results are released', { resultsReleasedAt: '2026-07-20T16:00:00Z' }],
    ['the judge has signed off', { judgeSignedOffAt: '2026-07-20T17:00:00Z' }],
  ])('is false when %s', (_name, change) => {
    expect(hasClassNotBegun({ ...NOT_BEGUN, ...change })).toBe(false);
  });
});

describe('isClassReadyForShowDay', () => {
  it('needs the paperwork printed and the class not begun', () => {
    expect(isClassReadyForShowDay([bundle('done')], NOT_BEGUN)).toBe(true);
    expect(isClassReadyForShowDay([bundle('todo')], NOT_BEGUN)).toBe(false);
    expect(isClassReadyForShowDay([bundle('reprint')], NOT_BEGUN)).toBe(false);
    expect(isClassReadyForShowDay([bundle('unknown')], NOT_BEGUN)).toBe(false);
    expect(isClassReadyForShowDay([], NOT_BEGUN)).toBe(false);
  });

  it('is false once scores exist or a start is recorded, however printed the paperwork', () => {
    expect(isClassReadyForShowDay([bundle('done')], { ...NOT_BEGUN, scoredCount: 2 })).toBe(false);
    expect(
      isClassReadyForShowDay([bundle('done')], {
        ...NOT_BEGUN,
        actualStart: '2026-07-20T14:00:00Z',
      })
    ).toBe(false);
  });

  it('is false when counts are unknown', () => {
    expect(isClassReadyForShowDay([bundle('done')], { lifecycle: 'not-started' })).toBe(false);
  });

  it('is false while a dog is held for a registration number', () => {
    expect(isClassReadyForShowDay([bundle('done')], { ...NOT_BEGUN, entriesHeld: 1 })).toBe(false);
  });

  it('is false for a class confirmed empty', () => {
    expect(
      isClassReadyForShowDay([bundle('done')], { ...NOT_BEGUN, entryCount: 0, runListCount: 0 })
    ).toBe(false);
  });

  it('shows as the ready milestone only when facts are given', () => {
    const all: ClassStep[] = [
      bundle('done'),
      { id: 'scoring-complete', label: 'Scoring complete', state: 'todo' },
      { id: 'judge-signature', label: 'Judge initials', state: 'todo' },
    ];
    expect(classMilestone(all, NOT_BEGUN)).toBe('ready');
    expect(classMilestone(all)).toBeNull();
  });
});

describe('noEntriesFix', () => {
  it('fires only for a confirmed-empty class on the card with nothing to open', () => {
    expect(noEntriesFix(bundle('todo'), { entryCount: 0, runListCount: 0 })).toBe(true);
    expect(noEntriesFix(bundle('todo'), { entryCount: 0 })).toBe(true);
  });

  it.each([
    ['pending entries on the run list', { entryCount: 0, runListCount: 2 }],
    ['an unknown entry count', { entryCount: null, runListCount: 0 }],
    ['a missing entry count', { runListCount: 0 }],
    ['an unknown run list', { entryCount: 0, runListCount: null }],
    ['entries', { entryCount: 3, runListCount: 3 }],
    ['entries moved out or not accepted', { entryCount: 0, runListCount: 0, entriesFiltered: 2 }],
  ])('does not fire for %s', (_name, facts) => {
    expect(noEntriesFix(bundle('todo'), facts)).toBe(false);
  });

  it('does not fire on a card that has paperwork to open, or on another step', () => {
    const facts = { entryCount: 0, runListCount: 0 };
    expect(noEntriesFix(bundle('todo', { opensRecords: true }), facts)).toBe(false);
    expect(noEntriesFix({ id: 'class-started', label: 'x', state: 'todo' }, facts)).toBe(false);
  });
});
