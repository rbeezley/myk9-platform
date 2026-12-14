import { describe, expect, it } from 'vitest';
import { hasUnsavedCreateWork } from './hasUnsavedCreateWork';

const base = {
  storeIsDirty: true,
  showName: 'Spring Specialty',
  suggestedShowName: null,
  trialCount: 0,
  completedSteps: [] as number[],
};

describe('hasUnsavedCreateWork', () => {
  it('is false when the store is clean', () => {
    expect(hasUnsavedCreateWork({ ...base, storeIsDirty: false, completedSteps: [0, 1] })).toBe(
      false
    );
  });
  it('is false for an empty draft', () => {
    expect(hasUnsavedCreateWork({ ...base, showName: '' })).toBe(false);
  });
  it('is false for an untouched auto-suggested name', () => {
    expect(hasUnsavedCreateWork({ ...base, suggestedShowName: 'Spring Specialty' })).toBe(false);
  });
  it('is true for a name she typed', () => {
    expect(hasUnsavedCreateWork({ ...base, suggestedShowName: 'Other' })).toBe(true);
  });
  it('is true when a trial exists, even on a suggested name', () => {
    expect(
      hasUnsavedCreateWork({ ...base, suggestedShowName: 'Spring Specialty', trialCount: 1 })
    ).toBe(true);
  });
  it('is true for trials with no name, and false for a whitespace-only name', () => {
    expect(hasUnsavedCreateWork({ ...base, showName: '', trialCount: 2 })).toBe(true);
    expect(hasUnsavedCreateWork({ ...base, showName: '   ' })).toBe(false);
  });
  it('is true once she has moved past the first step, even on a suggested name', () => {
    expect(
      hasUnsavedCreateWork({ ...base, suggestedShowName: 'Spring Specialty', completedSteps: [0] })
    ).toBe(true);
  });
});
