import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';

const mocks = vi.hoisted(() => ({ trials: vi.fn() }));
vi.mock('@/hooks/queries/useShowTrials', () => ({
  useShowTrials: () => ({ data: mocks.trials() }),
}));

import { ShowEditLimitLinks } from '../ShowEditLimitLinks';

describe('ShowEditLimitLinks (MYK9-3672)', () => {
  it("lists each trial's limit and jumps to Trials & dates", async () => {
    mocks.trials.mockReturnValue([
      { id: 't1', name: 'Trial 1', trial_number: '1', max_total_entries: 60 },
      { id: 't2', name: 'Trial 2', trial_number: '2', max_total_entries: null },
    ]);
    const onOpenTrials = vi.fn();
    const { user } = render(<ShowEditLimitLinks showId="s1" onOpenTrials={onOpenTrials} />);
    expect(screen.getByText('Trial 1: 60 · Trial 2: none')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Trials' }));
    expect(onOpenTrials).toHaveBeenCalled();
    expect(screen.getByRole('link', { name: 'Judge limits' })).toHaveAttribute(
      'href',
      expect.stringContaining('/shows/s1/')
    );
  });

  it('leaves the trial row out until the trials are read', () => {
    mocks.trials.mockReturnValue(undefined);
    render(<ShowEditLimitLinks showId="s1" />);
    expect(screen.queryByText('Limit per trial')).not.toBeInTheDocument();
  });
});
