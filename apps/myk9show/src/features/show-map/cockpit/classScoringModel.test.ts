import { describe, expect, it } from 'vitest';

import {
  canSwitchScoring,
  isClassOnPaper,
  judgeScoringModel,
  scoringOnScreen,
} from './classScoringModel';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const cls = (over: Partial<SecretaryCockpitClass>): SecretaryCockpitClass =>
  ({
    id: 'c',
    judgeId: 'j1',
    lifecycle: 'not-started',
    scoresOnPaper: null,
    ...over,
  }) as SecretaryCockpitClass;

describe('isClassOnPaper', () => {
  it('follows the class when it has a choice, else the show switch', () => {
    expect(isClassOnPaper(true, true)).toBe(true);
    expect(isClassOnPaper(false, false)).toBe(false);
    expect(isClassOnPaper(null, false)).toBe(true);
    expect(isClassOnPaper(null, true)).toBe(false);
  });

  it('is unknown, not a phone, while the show switch is unknown', () => {
    expect(isClassOnPaper(null, undefined)).toBeNull();
    expect(isClassOnPaper(true, undefined)).toBe(true);
  });
});

describe('scoringOnScreen', () => {
  const picks = (classOnPaper?: boolean, judgeOnPaper?: boolean) => ({
    classOnPaper,
    judgeOnPaper,
  });
  const shown = { switchable: true, boxOffered: true, stored: false };

  it('keeps both picks while their controls are shown', () => {
    expect(scoringOnScreen(picks(true, true), shown)).toEqual(picks(true, true));
  });

  it.each([
    ['both picks', picks(true, true)],
    ['a class pick alone', picks(true)],
    ['a box choice alone', picks(undefined, true)],
  ])('drops %s once the class cannot be switched', (_what, drafted) => {
    expect(scoringOnScreen(drafted, { ...shown, switchable: false })).toEqual(picks());
  });

  it("drops a box choice that is not offered, and keeps it as this class's own pick", () => {
    const noBox = { ...shown, boxOffered: false };
    expect(scoringOnScreen(picks(undefined, true), noBox)).toEqual(picks(true));
    expect(scoringOnScreen(picks(true, true), noBox)).toEqual(picks(true));
    expect(scoringOnScreen(picks(true), noBox)).toEqual(picks(true));
  });

  it('keeps no class pick that only repeats what is stored', () => {
    const noBox = { ...shown, boxOffered: false };
    expect(scoringOnScreen(picks(undefined, false), noBox)).toEqual(picks());
  });
});

describe('canSwitchScoring', () => {
  it('is off for complete and cancelled classes only', () => {
    expect(canSwitchScoring('complete')).toBe(false);
    expect(canSwitchScoring('cancelled')).toBe(false);
    expect(canSwitchScoring('in-progress')).toBe(true);
    expect(canSwitchScoring('not-started')).toBe(true);
    expect(canSwitchScoring(null)).toBe(true);
  });
});

describe('judgeScoringModel', () => {
  it('targets only that judge, and leaves over or cancelled classes alone', () => {
    const model = judgeScoringModel(
      [
        cls({ id: 'a' }),
        cls({ id: 'b', lifecycle: 'complete' }),
        cls({ id: 'c', lifecycle: 'cancelled' }),
        cls({ id: 'd', judgeId: 'j2' }),
        cls({ id: 'e', lifecycle: 'in-progress' }),
      ],
      'j1',
      true
    );
    expect(model.targets.map(c => c.id)).toEqual(['a', 'e']);
  });

  it('reads paper, phone and mixed against the show default', () => {
    const classes = [cls({ id: 'a', scoresOnPaper: true }), cls({ id: 'b' })];
    expect(judgeScoringModel(classes, 'j1', true).state).toBe('mixed');
    expect(judgeScoringModel(classes, 'j1', false).state).toBe('paper');
    expect(judgeScoringModel([cls({ id: 'b' })], 'j1', true).state).toBe('phone');
  });

  it('counts paper and phone classes and the classes left alone', () => {
    const model = judgeScoringModel(
      [
        cls({ id: 'a', scoresOnPaper: true }),
        cls({ id: 'b' }),
        cls({ id: 'c', lifecycle: 'complete' }),
      ],
      'j1',
      true
    );
    expect([model.paperCount, model.phoneCount, model.skipped]).toEqual([1, 1, 1]);
  });

  it('is unknown while the show switch is unknown and a class follows it', () => {
    expect(judgeScoringModel([cls({ id: 'a' })], 'j1', undefined).state).toBe('unknown');
  });

  it('has no state when the judge has nothing to switch', () => {
    expect(judgeScoringModel([], 'j1', true).state).toBeNull();
  });
});
