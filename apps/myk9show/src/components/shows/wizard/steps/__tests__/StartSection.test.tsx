/** MYK9-3040: the Start step's choices. */
import { render, screen } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useWizardStore } from '@/store/wizardStore';
import { WIZARD_STEP } from '@/store/wizardSteps';
import { StartSection } from '../sections/StartSection';

const h = vi.hoisted(() => ({ shows: [] as unknown[] }));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: () => ({ data: h.shows, isLoading: false, isError: false }),
}));
vi.mock('@/hooks/useUserClubIds', () => ({ useUserClubIds: () => null }));

const renderStart = () =>
  render(<StartSection clubId="c1" clubName="Green Country" clubField={null} paused={false} />);

describe('the Start step', () => {
  beforeEach(() => {
    h.shows = [];
    useWizardStore.getState().resetWizard();
  });

  it('is where a new show opens', () => {
    expect(useWizardStore.getState().currentStep).toBe(WIZARD_STEP.START);
  });

  it('grays out Clone for a club with no earlier show, and says why', () => {
    renderStart();
    expect(screen.getByText(/Green Country has no earlier show yet/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /select an existing show/i })
    ).not.toBeInTheDocument();
  });

  it('goes to Basics with a blank show', async () => {
    renderStart();
    await userEvent.click(screen.getByRole('button', { name: 'Start with a blank show' }));
    expect(useWizardStore.getState().currentStep).toBe(WIZARD_STEP.BASICS);
    expect(useWizardStore.getState().completedSteps).toContain(WIZARD_STEP.START);
  });

  it('offers to continue, not start blank, after she comes back', () => {
    useWizardStore.setState({ completedSteps: [WIZARD_STEP.START] });
    renderStart();
    expect(screen.getByRole('button', { name: 'Continue with this show' })).toBeInTheDocument();
  });
});
