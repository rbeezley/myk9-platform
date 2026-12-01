/**
 * MYK9-2644: a blank or 0 day-of fee follows the pre-entry fee. Review says so, never "$0.00",
 * which reads as "day-of entries are free".
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ReviewStep } from '../ReviewStep';
import { createWizardTrialView } from '@/utils/wizardTrialNames';

const mocks = vi.hoisted(() => ({ dayOfShowFee: 35 as number | string | undefined }));

const trialView = createWizardTrialView(
  [{ id: 't1', trialDate: '2026-07-01T09:00:00', nameOverride: 'Saturday Trial' }],
  []
);

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useResolvePersonName', () => ({
  useResolvePersonName: () => (id: string) => `Person ${id}`,
}));
vi.mock('@/store/clubStore', () => ({
  useClubStore: () => ({ clubs: [{ id: 'club-1', name: 'Test Club' }] }),
}));
vi.mock('@/store/wizardStore', () => ({
  useWizardStore: () => ({
    show: {
      name: 'Spring Classic',
      organization: 'AKC',
      startDate: '2026-07-01',
      endDate: '2026-07-02',
      entryOpenDate: '2026-06-01',
      entryCloseDate: '2026-06-25',
      preEntryFee: 30,
      dayOfShowFee: mocks.dayOfShowFee,
      location: 'Fairgrounds',
      clubId: 'club-1',
      judgeIds: [],
      officials: { chairman: ['p-1'], secretary: ['p-2'] },
    },
    trials: [
      {
        id: 't1',
        nameOverride: 'Saturday Trial',
        trialDate: '2026-07-01',
        startTimeDraft: '09:00 AM',
        eventNumber: '1',
        trialType: 'Scent Work',
        classes: [{ templateId: 'x', customizations: {} }],
      },
    ],
    judgeDetails: {},
    markStepCompleted: vi.fn(),
    setCurrentStep: vi.fn(),
  }),
}));

beforeEach(() => {
  mocks.dayOfShowFee = 35;
});

function dayOfFeeCell(): string | null | undefined {
  return screen.getByText('Day-of-Show Fee').nextElementSibling?.textContent;
}

describe('Review step day-of-show fee (MYK9-2644)', () => {
  it('shows a day-of fee above 0', () => {
    render(<ReviewStep trialView={trialView} onCreateShow={vi.fn()} />);
    expect(dayOfFeeCell()).toBe('$35.00');
  });

  it.each([0, '', '0', undefined])('says none, never "$0.00", for %j', dayOfShowFee => {
    mocks.dayOfShowFee = dayOfShowFee;
    render(<ReviewStep trialView={trialView} onCreateShow={vi.fn()} />);
    expect(dayOfFeeCell()).toBe('None (pre-entry fee applies)');
  });
});
