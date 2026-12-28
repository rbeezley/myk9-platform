import { describe, it, expect } from 'vitest';
import {
  resolveTrialCheckin,
  resolveClassCheckin,
  countOverriddenClasses,
} from '../overrideTreeUtils';
import type {
  ShowSettings,
  TrialOverrideEntry,
  ClassOverrideEntry,
} from '@/hooks/queries/useShowSettingsDatabase';

const settings: ShowSettings = {
  visibility: {
    placement: 'manual_release',
    qualification: 'manual_release',
    time: 'manual_release',
    faults: 'manual_release',
    preset: 'review',
    inheritedFrom: 'show',
  },
  selfCheckinEnabled: true,
  hasExplicitSettings: true,
};

describe('overrideTreeUtils — check-in cascade', () => {
  it('trial check-in inherits from show', () => {
    const f = resolveTrialCheckin(settings, undefined);
    expect(f.hasOverride).toBe(false);
    expect(f.effective).toBe(true);
    expect(f.label).toBe('Same as the show setting');
  });

  it('trial check-in override is honored even when false', () => {
    const trial: TrialOverrideEntry = { trialId: 't1', override: {}, selfCheckinEnabled: false };
    const f = resolveTrialCheckin(settings, trial);
    expect(f.hasOverride).toBe(true);
    expect(f.effective).toBe(false);
    expect(f.source).toBe('trial');
  });

  it('class check-in falls back to trial then show', () => {
    const trial: TrialOverrideEntry = { trialId: 't1', override: {}, selfCheckinEnabled: false };
    const f = resolveClassCheckin(settings, undefined, trial);
    expect(f.source).toBe('trial');
    expect(f.effective).toBe(false);
    expect(f.label).toBe('Same as the trial setting');
  });

  it('class check-in override wins', () => {
    const trial: TrialOverrideEntry = { trialId: 't1', override: {}, selfCheckinEnabled: false };
    const cls: ClassOverrideEntry = {
      classId: 'c1',
      trialId: 't1',
      override: {},
      selfCheckinEnabled: true,
    };
    const f = resolveClassCheckin(settings, cls, trial);
    expect(f.source).toBe('class');
    expect(f.effective).toBe(true);
  });

  it('ignores an old visibility override when resolving check-in', () => {
    const cls: ClassOverrideEntry = {
      classId: 'c1',
      trialId: 't1',
      override: { preset: 'open' },
      selfCheckinEnabled: null,
    };
    expect(resolveClassCheckin(settings, cls, undefined).source).toBe('show');
  });
});

describe('countOverriddenClasses', () => {
  it('counts only check-in overrides', () => {
    const overrides: ClassOverrideEntry[] = [
      { classId: 'c1', trialId: 't1', override: { preset: 'review' }, selfCheckinEnabled: null },
      { classId: 'c2', trialId: 't1', override: {}, selfCheckinEnabled: false },
      { classId: 'c3', trialId: 't1', override: {}, selfCheckinEnabled: null },
    ];
    expect(countOverriddenClasses(['c1', 'c2', 'c3'], overrides)).toBe(1);
  });
});
