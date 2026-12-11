/** A saved run with more areas than the sheet now has (MYK9-2927). */
import { renderHook, act } from '@testing-library/react';
import { describe, it, expect } from 'vitest';

import { useScoresheetScoring, type ScoresheetScoringConfig } from './useScoresheetScoring';
import type { ResolvedClassRules, ScoreData } from '../types';

const rulesFor = (overrides: Partial<ResolvedClassRules> = {}): ResolvedClassRules => ({
  areaCount: 1,
  timerMode: 'single',
  maxTimeSeconds: 180,
  hideCount: 1,
  hidesKnown: true,
  distractionCount: 0,
  ...overrides,
});

const savedScore = (overrides: Partial<ScoreData> = {}): ScoreData => ({
  resultText: 'Q',
  searchTime: '0:45.20',
  areas: { 'area 1': '0:45.20 FOUND CORRECT' },
  areaTimes: ['0:45.20'],
  correctCount: 2,
  incorrectCount: 1,
  faultCount: 0,
  finishCallErrors: 0,
  points: 0,
  ...overrides,
});

const setup = (config: Partial<ScoresheetScoringConfig> = {}) =>
  renderHook(() => useScoresheetScoring({ rules: rulesFor(), ...config }));

describe('useScoresheetScoring: a saved run with more areas than the sheet now has (MYK9-2927)', () => {
  // A flexible class changed from 2 areas to 1 after the dog ran.
  const twoAreaRun = savedScore({
    searchTime: '1:20.00',
    areas: { 'area 1': '0:45.00 FOUND CORRECT', 'area 2': '0:35.00 FOUND CORRECT' },
    areaTimes: ['0:45.00', '0:35.00'],
  });

  it('carries the extra area time and the full total through a fault correction', () => {
    const { result } = setup({ existingScore: twoAreaRun });
    act(() => result.current.setFaultCount(1));
    const data = result.current.buildScoreData();
    expect(data.areaTimes).toEqual(['0:45.00', '0:35.00']);
    expect(data.searchTime).toBe('1:20.00');
    expect(data.areas['area 2']).toBe('0:35.00 NOT FOUND INCORRECT');
  });

  it('adds a corrected current-area time to the carried one', () => {
    const { result } = setup({ existingScore: twoAreaRun });
    act(() => result.current.handleAreaUpdate(0, 'time', '0:50.00'));
    const data = result.current.buildScoreData();
    expect(data.areaTimes).toEqual(['0:50.00', '0:35.00']);
    expect(data.searchTime).toBe('1:25.00');
  });

  it('lists the carried area for the read-back and does not check it against the limit', () => {
    const { result } = setup({
      rules: rulesFor({ maxTimeSeconds: 90, storedAreaMaxTimeSeconds: [90, 90, 90] }),
      existingScore: savedScore({ ...twoAreaRun, areaTimes: ['0:45.00', '2:50.00'] }),
      qualifiedRules: {},
    });
    expect(result.current.carriedAreas).toEqual([{ areaName: 'Area 2', time: '2:50.00' }]);
    act(() => result.current.setQualifying('Q'));
    expect(result.current.qualifiedTimeProblems).toEqual([null]);
    expect(result.current.validate().valid).toBe(true);
  });

  const overLimit = (resultText = 'Q') => ({
    rules: rulesFor({ maxTimeSeconds: 90, storedAreaMaxTimeSeconds: [90, 90, 90] }),
    existingScore: savedScore({
      resultText,
      searchTime: '2:35.00',
      areaTimes: ['0:45.00', '1:50.00'],
      areas: { 'area 1': '0:45.00 NOT FOUND INCORRECT', 'area 2': '1:50.00 NOT FOUND INCORRECT' },
    }),
  });

  it('keeps an over-limit retired time on a fault-only correction of a Qualified run', () => {
    const { result } = setup(overLimit());
    act(() => result.current.setFaultCount(1));
    const data = result.current.buildScoreData();
    expect(data.areaTimes).toEqual(['0:45.00', '1:50.00']);
    expect(data.searchTime).toBe('2:35.00');
  });

  it('keeps an over-limit retired time when the result is not Qualified', () => {
    const { result } = setup(overLimit('NQ'));
    act(() => result.current.handleAreaUpdate(0, 'time', '0:50.00'));
    expect(result.current.buildScoreData().areaTimes).toEqual(['0:50.00', '1:50.00']);
  });

  it('drops an over-limit retired time when a Qualified correction changes a time', () => {
    const { result } = setup(overLimit());
    act(() => result.current.handleAreaUpdate(0, 'time', '0:50.00'));
    expect(result.current.carriedAreas).toEqual([]);
    expect(result.current.buildScoreData().areaTimes).toEqual(['0:50.00', '']);
  });

  it("carries a retired-area time that fits that area's own stored limit", () => {
    const { result } = setup({
      rules: rulesFor({ maxTimeSeconds: 90, storedAreaMaxTimeSeconds: [90, 120, 90] }),
      existingScore: savedScore({ ...twoAreaRun, areaTimes: ['0:45.00', '1:50.00'] }),
    });
    // Editing a time on a Qualified run makes the server check the retired area against its limit.
    act(() => result.current.handleAreaUpdate(0, 'time', '0:50.00'));
    expect(result.current.carriedAreas).toEqual([{ areaName: 'Area 2', time: '1:50.00' }]);
  });

  it("drops it when the area's own stored limit is lower than the time", () => {
    const { result } = setup({
      rules: rulesFor({ maxTimeSeconds: 120, storedAreaMaxTimeSeconds: [120, 90, 120] }),
      existingScore: savedScore({ ...twoAreaRun, areaTimes: ['0:45.00', '1:50.00'] }),
    });
    act(() => result.current.handleAreaUpdate(0, 'time', '0:50.00'));
    expect(result.current.carriedAreas).toEqual([]);
  });

  it('carries nothing on a fresh score', () => {
    const { result } = setup();
    expect(result.current.carriedAreas).toEqual([]);
    expect(result.current.buildScoreData().areaTimes).toEqual(['']);
  });
});
