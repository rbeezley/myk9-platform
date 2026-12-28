import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Trial } from '@/components/trials/types/trial.types';

const mocks = vi.hoisted(() => ({ entries: vi.fn() }));
vi.mock('@/hooks/queries/useTrialEntries', () => ({
  useTrialEntries: (trialId: string) => ({ data: mocks.entries(trialId) }),
}));

import { TrialEditPanel } from '../TrialEditPanel';

const baseTrial = {
  name: 'Saturday Trial 1',
  showId: 'show-1',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'Upcoming' as Trial['status'],
  plannedStartTime: '09:00 AM',
  eventNumber: '1',
  order: '1',
  timezone: 'America/Chicago',
};

const LABEL = /entry limit for this trial/i;

function renderPanel(maxTotalEntries: number | null) {
  const onSave = vi.fn<(trial: Partial<Trial>) => Promise<void>>(async () => undefined);
  const view = render(
    <TrialEditPanel
      open
      onClose={vi.fn()}
      trialId="trial-1"
      trialName="Saturday Trial 1"
      initialTrialData={{ ...baseTrial, maxTotalEntries }}
      organization="AKC"
      onSave={onSave}
    />
  );
  const save = () => view.user.click(screen.getAllByRole('button', { name: /save changes/i })[0]!);
  return { ...view, onSave, save };
}

beforeEach(() => {
  mocks.entries.mockReturnValue(undefined);
});

describe('Edit Trial, Entry limit (MYK9-3672)', () => {
  it('saves a typed limit', async () => {
    const { user, onSave, save } = renderPanel(null);
    const box = await screen.findByLabelText(LABEL);
    expect(box).toHaveValue('');
    await user.type(box, '60');
    await save();
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ maxTotalEntries: 60 }))
    );
  });

  it('clears the limit when the box is emptied', async () => {
    const { user, onSave, save } = renderPanel(60);
    await user.clear(await screen.findByLabelText(LABEL));
    await save();
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ maxTotalEntries: null }))
    );
  });

  it('does not send a limit nobody touched', async () => {
    const { user, onSave, save } = renderPanel(60);
    await user.type(await screen.findByLabelText(/trial name/i), ' B');
    await save();
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave.mock.calls[0]![0]).not.toHaveProperty('maxTotalEntries');
  });

  it.each(['0', '12.5', 'abc'])('refuses %s and saves nothing', async bad => {
    const { user, onSave, save } = renderPanel(null);
    await user.type(await screen.findByLabelText(LABEL), bad);
    await save();
    expect(await screen.findAllByText(/enter a whole number of 1 or more/i)).not.toHaveLength(0);
    expect(onSave).not.toHaveBeenCalled();
  });

  it('counts the entries that hold a spot, and says no count until they are read', async () => {
    const { rerender } = renderPanel(60);
    expect(
      await screen.findByText('The show, class and judge limits still apply.')
    ).toBeInTheDocument();
    mocks.entries.mockReturnValue([
      { entry_status: 'paid' },
      { entry_status: 'confirmed' },
      { entry_status: 'withdrawn' },
    ]);
    rerender(
      <TrialEditPanel
        open
        onClose={vi.fn()}
        trialId="trial-1"
        trialName="Saturday Trial 1"
        initialTrialData={{ ...baseTrial, maxTotalEntries: 60 }}
      />
    );
    expect(
      screen.getByText('2 entries so far. The show, class and judge limits still apply.')
    ).toBeInTheDocument();
  });
});
