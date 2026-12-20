import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { TRIAL_MONEY_NOTE, TrialFinancialsCard } from '../TrialFinancialsCard';

vi.mock('@/components/secretary/FinancialSummary', () => ({
  FinancialSummary: ({ trialId }: { trialId: string }) => (
    <div data-testid="financial-summary" data-trial-id={trialId} />
  ),
}));

// Two days of a show often both have a "Trial 1" (MYK9-1320 review): the date tells them apart.
const trials = [
  { id: 'sat-1', name: 'Trial 1', trial_number: 'Trial 1', date: '2026-12-05' },
  { id: 'sun-1', name: 'Trial 1', trial_number: 'Trial 1', date: '2026-12-06' },
];

describe('TrialFinancialsCard', () => {
  it('labels same-named trials on different days by their date', () => {
    render(<TrialFinancialsCard trialId="sun-1" trials={trials} onPickTrial={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Trial 1 · 12/5/2026' })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getByRole('button', { name: 'Trial 1 · 12/6/2026' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    expect(
      screen.getByRole('heading', { name: 'Entries and fees: Trial 1 · 12/6/2026' })
    ).toBeInTheDocument();
  });

  // MYK9-2710: money is the entry form's, which can cover more than one trial.
  it('prints no trial money and says where the money is', () => {
    render(<TrialFinancialsCard trialId="sat-1" trials={trials} onPickTrial={vi.fn()} />);

    expect(screen.getByText(TRIAL_MONEY_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(/Collected \$/)).not.toBeInTheDocument();
  });

  it('asks for a trial, with no money note, when none is picked', () => {
    render(<TrialFinancialsCard trialId="all" trials={trials} onPickTrial={vi.fn()} />);

    expect(screen.queryByText(TRIAL_MONEY_NOTE)).not.toBeInTheDocument();
    expect(screen.queryByTestId('financial-summary')).not.toBeInTheDocument();
  });
});
