/**
 * MYK9-3270 (Codex round 1): a new random-draw show whose draw period the database would refuse or
 * move is blocked on Review, never saved as first received with a warning.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { useWizardStore, type WizardState } from '@/store/wizardStore';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { ReviewStep } from '../ReviewStep';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/hooks/useResolvePersonName', () => ({
  useResolvePersonName: () => (id: string) => `Person ${id}`,
}));
vi.mock('@/store/clubStore', () => ({
  useClubStore: () => ({ clubs: [{ id: 'club-1', name: 'Test Club' }] }),
}));

const trialView = createWizardTrialView(
  [{ id: 't1', trialDate: '2027-03-20T09:00:00', nameOverride: 'Saturday Trial' }],
  []
);
const drawn = { entryMethod: 'random_draw', allowWaitlists: false, waitlistLimit: null } as const;

function seed(entryAcceptance: Pick<WizardState, 'entryAcceptance'>) {
  useWizardStore.setState(state => ({
    editBaselineJudgeIds: null,
    show: {
      ...state.show,
      name: 'Spring Classic',
      startDate: '2027-03-20',
      endDate: '2027-03-21',
      location: 'Fairgrounds',
      clubId: 'club-1',
      entryOpenDate: '2027-02-01',
      entryOpenTime: '08:00',
      entryCloseDate: '2027-03-15',
      entryCloseTime: '23:59',
      officials: { chairman: ['p-1'], secretary: ['p-2'], steward: [] },
    },
    trials: [
      {
        id: 't1',
        nameOverride: 'Saturday Trial',
        trialDate: '2027-03-20',
        startTimeDraft: '09:00 AM',
        eventNumber: '1',
        trialType: 'Scent Work',
        classes: [{ templateId: 'x', customizations: {} }],
      },
    ] as never,
    ...entryAcceptance,
  }));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Review blocks an invalid draw period', () => {
  it('a draw period after entries close blocks Add Show', async () => {
    seed({ entryAcceptance: { ...drawn, drawCloseDate: '2027-03-18' } });
    const onCreateShow = vi.fn();
    render(<ReviewStep trialView={trialView} onCreateShow={onCreateShow} />);
    await userEvent.click(screen.getByRole('button', { name: /add show/i }));
    expect(onCreateShow).not.toHaveBeenCalled();
  });

  it('a valid draw period lets Add Show through', async () => {
    seed({ entryAcceptance: { ...drawn, drawCloseDate: '2027-03-10' } });
    const onCreateShow = vi.fn();
    render(<ReviewStep trialView={trialView} onCreateShow={onCreateShow} />);
    await userEvent.click(screen.getByRole('button', { name: /add show/i }));
    expect(onCreateShow).toHaveBeenCalledTimes(1);
  });
});
