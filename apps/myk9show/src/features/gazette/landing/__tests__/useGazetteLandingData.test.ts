import { render, renderHook, screen } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';
import { useGazetteLandingData, buildJourneySteps } from '../useGazetteLandingData';
import { JudgesSection } from '../sections/JudgesSection';

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByShowQuery: () => ({ data: [] }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: null, loading: false }),
}));

const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(QueryClientProvider, { client: new QueryClient() }, children);

const baseShow = (overrides: Partial<Show> = {}): Show =>
  ({
    id: 'show-1',
    name: 'Spring Scent Work Trial',
    organization: 'AKC',
    clubName: 'Bexar County Kennel Club',
    startDate: '2026-06-12',
    endDate: '2026-06-14',
    entryOpenDate: '2026-04-15',
    entryCloseDate: '2026-06-03',
    preEntryFee: '25',
    ...overrides,
  }) as Show;

describe('useGazetteLandingData', () => {
  it('maps show / club / dates onto the data shape', () => {
    const { result } = renderHook(() => useGazetteLandingData(baseShow(), null, []), { wrapper });
    expect(result.current.clubName).toBe('Bexar County Kennel Club');
    expect(result.current.showName).toBe('Spring Scent Work Trial');
    expect(result.current.trialStartDate).toBe('2026-06-12');
    expect(result.current.trialEndDate).toBe('2026-06-14');
    expect(result.current.entryWizardUrl).toBe('/shows/show-1/register');
  });

  it('falls back to /shows when show id is missing', () => {
    const show = baseShow();
    delete (show as { id?: string }).id;
    const { result } = renderHook(() => useGazetteLandingData(show, null, []), { wrapper });
    expect(result.current.entryWizardUrl).toBe('/shows');
  });

  it('emits a fee row for preEntryFee', () => {
    const { result } = renderHook(() => useGazetteLandingData(baseShow(), null, []), { wrapper });
    expect(result.current.fees.length).toBeGreaterThan(0);
    expect(result.current.fees[0].label).toBe('First entry');
  });

  // Codex P2 on MYK9-704, last hop: the real trial props through the gazette
  // hook into the rendered JudgesSection, so no gazette projection can drop
  // one of two same-named trials.
  it('renders both of a judge’s same-named trials, disambiguated by date', () => {
    const trials = [
      {
        id: 't-sat',
        name: 'Trial 1',
        trialNumber: 'Trial 1',
        trialDate: '2026-10-31',
        judge: 'Mrs. Beagles',
      },
      {
        id: 't-sun',
        name: 'Trial 1',
        trialNumber: 'Trial 1',
        trialDate: '2026-11-01',
        judge: 'Mrs. Beagles',
      },
    ] as never[];
    const { result } = renderHook(() => useGazetteLandingData(baseShow(), null, trials), {
      wrapper,
    });

    render(
      React.createElement(JudgesSection, {
        judges: result.current.judges,
      })
    );

    expect(screen.getByText('Trial 1 (Sat, Oct 31) · Trial 1 (Sun, Nov 1)')).toBeInTheDocument();
  });

  it('dedups judges across trials and labels them by trial name (MYK9-704)', () => {
    const trials = [
      {
        id: 't1',
        name: 'Trial 1',
        trialNumber: 'Trial 1',
        trialDate: '2026-06-12',
        judge: 'Mrs. Beagles',
      },
      {
        id: 't2',
        name: 'Trial 3',
        trialNumber: 'Trial 3',
        trialDate: '2026-06-13',
        judge: 'Mrs. Beagles',
      },
      {
        id: 't3',
        name: 'Trial 5',
        trialNumber: 'Trial 5',
        trialDate: '2026-06-14',
        judge: 'Mr. Whitfield',
      },
    ] as never[];
    const { result } = renderHook(() => useGazetteLandingData(baseShow(), null, trials), {
      wrapper,
    });
    expect(result.current.judges).toHaveLength(2);
    const beagles = result.current.judges.find(j => j.name === 'Mrs. Beagles');
    expect(beagles?.trials).toEqual(['Trial 1', 'Trial 3']);
  });

  it("derives entryLimit from the show's total entry limit", () => {
    const trials = [
      { id: 't1', trialNumber: 1, trialDate: '2026-06-12', maxTotalEntries: 60 },
      { id: 't2', trialNumber: 2, trialDate: '2026-06-12' },
    ] as never[];
    const { result } = renderHook(
      () => useGazetteLandingData(baseShow({ maxTotalEntries: 90 }), null, trials),
      { wrapper }
    );
    expect(result.current.entryLimit).toBe(90);
  });

  it('lifts hospitality / accommodations from published experience supplemental', () => {
    const show = baseShow({
      experienceIsPublished: true,
      experiencePublishedContent: {
        style: 'gazette',
        generatedAt: '2026-05-09T14:00:00.000Z',
        narratives: { showHours: 'Hours', trialInformation: 'Info' },
        supplemental: {
          vetClinic: { name: 'Alamo Vet', address: '8420 Pat Booker Rd', phone: '(210) 555-2840' },
          accommodations: [{ name: 'Hampton Inn', address: '100 Live Oak', phone: '555-0100' }],
          hospitalityNotes: 'Tacos at check-in.',
          awardsDescription: 'Rosettes presented daily.',
          additionalNotes: null,
        },
        outputs: { premiumUrl: null },
      },
    } as never);
    const { result } = renderHook(() => useGazetteLandingData(show, null, []), { wrapper });
    expect(result.current.hospitalityNotes).toBe('Tacos at check-in.');
    expect(result.current.awardsDescription).toBe('Rosettes presented daily.');
    expect(result.current.accommodations).toHaveLength(2); // 1 hotel + 1 vet
    expect(result.current.accommodations[0].type).toBe('Lodging');
    expect(result.current.accommodations[1].type).toBe('Emergency vet');
  });

  it('officers default to an empty array', () => {
    const { result } = renderHook(() => useGazetteLandingData(baseShow(), null, []), { wrapper });
    expect(result.current.officers).toEqual([]);
  });

  it('drops the day-of fee when the show takes no day-of entries (MYK9-3416)', () => {
    const labels = (acceptsDayOfEntries: boolean) =>
      renderHook(
        () =>
          useGazetteLandingData(baseShow({ dayOfShowFee: '25', acceptsDayOfEntries }), null, []),
        { wrapper }
      ).result.current.fees.map(fee => fee.label);
    expect(labels(true)).toContain('Day-of entry');
    expect(labels(false)).not.toContain('Day-of entry');
  });
});

describe('buildJourneySteps', () => {
  it('filters out steps without a date', () => {
    const steps = buildJourneySteps('2026-04-15', null, null, '2026-06-12', '2026-06-14');
    expect(steps.every(s => s.date !== null)).toBe(true);
    expect(steps).toHaveLength(3);
  });

  it('marks past dates as done', () => {
    const past = '2020-01-01';
    const steps = buildJourneySteps(past, null, null, null, null);
    expect(steps[0].status).toBe('done');
  });

  it('marks far-future dates as future', () => {
    const future = '2099-01-01';
    const steps = buildJourneySteps(future, null, null, null, null);
    expect(steps[0].status).toBe('future');
  });
});
