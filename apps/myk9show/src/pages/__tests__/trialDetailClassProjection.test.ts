import { describe, expect, it } from 'vitest';
import { isUnsetJudgeName } from '@/utils/classJudgeDisplay';
import { toTrialDetailClass } from '../trialDetailClassProjection';

describe('toTrialDetailClass judge name', () => {
  it('projects a class with no judge as unset text, not the literal TBD', () => {
    const projected = toTrialDetailClass(
      { id: 'c1', judge: '', status: 'Scheduled' } as Parameters<typeof toTrialDetailClass>[0],
      0
    );

    expect(projected.judgeName).toBe('');
    expect(isUnsetJudgeName(projected.judgeName)).toBe(true);
  });

  it.each([undefined, null])(
    'projects a replicated row with judge %j as unset, id included',
    judge => {
      const projected = toTrialDetailClass(
        { id: 'c1', judge, status: 'Scheduled' } as unknown as Parameters<
          typeof toTrialDetailClass
        >[0],
        0
      );

      expect(projected.judgeName).toBe('');
      expect(projected.judgeId).toBe('');
    }
  );

  it('keeps a real judge name', () => {
    const projected = toTrialDetailClass(
      { id: 'c1', judge: 'Pat Judge', status: 'Scheduled' } as Parameters<
        typeof toTrialDetailClass
      >[0],
      0
    );

    expect(projected.judgeName).toBe('Pat Judge');
  });
});

// MYK9-3769: a field the projection drops never reaches Edit class, which then hides it.
describe('toTrialDetailClass judging time', () => {
  const project = (judgingSecondsPerDog: number | null) =>
    toTrialDetailClass(
      { id: 'c1', judgingSecondsPerDog } as unknown as Parameters<typeof toTrialDetailClass>[0],
      0
    );

  it('carries a stored time and a blank one', () => {
    expect(project(75).judgingSecondsPerDog).toBe(75);
    expect(project(null).judgingSecondsPerDog).toBeNull();
  });
});
