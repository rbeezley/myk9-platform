/**
 * MYK9-2686: the timeline's entry milestones sit at the window's instants and name the time,
 * and the landing reads the show's close day only (the server has no other).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { buildLandingData, buildJourneySteps } from '../landingData';
import { buildLandingEntryWindow } from '../entryWindowLabels';
import { resolveEntryWindow } from '@/features/_shared/entryWindowMoment';

const window = buildLandingEntryWindow(
  resolveEntryWindow(
    {
      entryOpenDate: '2026-12-05T00:00:00+00:00',
      entryOpenTime: '08:00:00',
      entryCloseDate: '2026-12-19T00:00:00+00:00',
      entryCloseTime: '17:00:00',
    },
    'America/Chicago'
  )
);

const steps = () =>
  buildJourneySteps(
    '2026-12-05T00:00:00+00:00',
    '2026-12-19T00:00:00+00:00',
    null,
    null,
    null,
    window
  );

describe('journey entry milestones', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('at 4:59 PM on close day "Entries close" is not done and names 5:00 PM', () => {
    // Dec 19 16:59 CST = 22:59 UTC.
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    const close = steps().find(step => step.label === 'Entries close');
    expect(close?.status).not.toBe('done');
    expect(close?.description).toContain('5:00 PM');
    expect(close?.time).toBe('5:00 PM');
  });

  it('at 5:01 PM it is done', () => {
    vi.setSystemTime(new Date('2026-12-19T23:01:00Z'));
    expect(steps().find(step => step.label === 'Entries close')?.status).toBe('done');
  });

  it('names the opening time on "Entries open"', () => {
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    expect(steps().find(step => step.label === 'Entries open')?.description).toContain('8:00 AM');
  });
});

describe('buildLandingData close date', () => {
  const show = { id: 's1', name: 'S', entryOpenDate: '2026-12-05' } as unknown as Show;
  const trial = {
    id: 't1',
    showId: 's1',
    trialDate: '2027-01-23',
    entryCloseDate: '2026-12-10',
  } as unknown as Trial;

  it('advertises no deadline when the show has no close day, even if a trial has one', () => {
    const data = buildLandingData(show, trial, [trial], null);
    expect(data.entryCloseDate).toBeNull();
    expect(data.entryWindow?.close).toBeNull();
  });
});
