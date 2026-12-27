import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Trial } from '@/components/trials/types/trial.types';
import { TrialEditPanel, trialEventNumberRules } from '../TrialEditPanel';

const initialTrialData = {
  name: 'Saturday AM',
  showId: 'show-uuid-1234',
  showName: 'Darboshea',
  trialDate: '2026-10-10',
  trialNumber: '1',
  status: 'Upcoming' as Trial['status'],
  plannedStartTime: '09:00 AM',
  eventNumber: '',
  order: '1',
  // Stored as an instant: 9:12 AM in Chicago (CDT) on Oct 10.
  timeStarted: '2026-10-10T14:12:00.000Z',
  timezone: 'America/Chicago',
};

function renderPanel(organization: string, onSave = vi.fn(async () => undefined)) {
  return render(
    <TrialEditPanel
      open
      onClose={vi.fn()}
      trialId="trial-1"
      trialName="Saturday AM"
      initialTrialData={initialTrialData}
      organization={organization}
      onSave={onSave}
    />
  );
}

describe('trialEventNumberRules', () => {
  it('hides the event number for UKC and only reminds for AKC or an unknown organization', () => {
    expect(trialEventNumberRules('UKC')).toEqual({ show: false, remind: false });
    expect(trialEventNumberRules('AKC')).toEqual({ show: true, remind: true });
    expect(trialEventNumberRules('ASCA')).toEqual({ show: true, remind: false });
    expect(trialEventNumberRules(undefined)).toEqual({ show: true, remind: true });
  });
});

describe('TrialEditPanel with blank numbers (MYK9-3658)', () => {
  const save = () => screen.getAllByRole('button', { name: /save changes/i })[0]!;

  function renderBlank(trialNumber: string, onSave = vi.fn(async () => undefined)) {
    return render(
      <TrialEditPanel
        open
        onClose={vi.fn()}
        trialId="trial-1"
        trialName="Saturday AM"
        initialTrialData={{ ...initialTrialData, trialNumber }}
        organization="AKC"
        onSave={onSave}
      />
    );
  }

  it('saves a new start time on an AKC trial with no numbers, and leaves the number unsent', async () => {
    const onSave = vi.fn(async () => undefined);
    const { user } = renderBlank('', onSave);
    expect(screen.getByText(/this trial has no number yet/i)).toBeInTheDocument();
    expect(screen.getByText(/add it when it is assigned/i)).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /scheduling/i }));
    await user.click(await screen.findByRole('button', { name: 'Clear Actual Start' }));
    await user.click(save());

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ timeStarted: '', eventNumber: '' })
    );
    expect(onSave).toHaveBeenCalledWith(
      expect.not.objectContaining({ trialNumber: expect.anything() })
    );
  });

  it('still refuses to erase a number the trial already has', async () => {
    const onSave = vi.fn(async () => undefined);
    const { user } = renderBlank('1', onSave);
    await user.clear(screen.getByLabelText(/trial number/i));
    await user.click(save());

    expect(await screen.findByText('Please enter a trial number')).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('TrialEditPanel (MYK9-1086)', () => {
  it('has no Event Number field on a UKC trial', async () => {
    renderPanel('UKC');
    // Positive control: the same tab's Trial Number field is there.
    expect(await screen.findByLabelText(/trial number/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/event number/i)).not.toBeInTheDocument();
  });

  it('keeps the Event Number field on an AKC trial', async () => {
    renderPanel('AKC');
    expect(await screen.findByLabelText(/event number/i)).toBeInTheDocument();
  });

  it('clears a recorded Actual Start', async () => {
    const { user } = renderPanel('UKC');
    await user.click(screen.getByRole('tab', { name: /scheduling/i }));

    await user.click(await screen.findByRole('button', { name: 'Clear Actual Start' }));

    expect(screen.getByLabelText('Actual Start')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear Actual Start' })).not.toBeInTheDocument();
  });

  it('shows a stored start as clock time in the trial zone', async () => {
    const { user } = renderPanel('UKC');
    await user.click(screen.getByRole('tab', { name: /scheduling/i }));

    expect(await screen.findByLabelText('Actual Start')).toHaveValue('9:12 AM');
  });

  it('saves a cleared start as blank, never as raw text', async () => {
    const onSave = vi.fn(async () => undefined);
    const { user } = renderPanel('UKC', onSave);
    await user.click(screen.getByRole('tab', { name: /scheduling/i }));
    await user.click(await screen.findByRole('button', { name: 'Clear Actual Start' }));
    await user.click(screen.getAllByRole('button', { name: /save changes/i })[0]!);

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ timeStarted: '' }));
  });

  it('refuses an unreadable start instead of dropping it on save', async () => {
    const onSave = vi.fn(async () => undefined);
    const { user } = renderPanel('UKC', onSave);
    await user.click(screen.getByRole('tab', { name: /scheduling/i }));
    await user.click(await screen.findByRole('button', { name: 'Clear Actual Start' }));
    await user.type(screen.getByLabelText('Actual Start'), '9:75');
    await user.click(screen.getAllByRole('button', { name: /save changes/i })[0]!);

    expect(
      await screen.findByText('Please enter a valid time (e.g., 9:00 AM)')
    ).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves a typed start as an instant on the trial date', async () => {
    const onSave = vi.fn(async () => undefined);
    const { user } = renderPanel('UKC', onSave);
    await user.click(screen.getByRole('tab', { name: /scheduling/i }));
    await user.click(await screen.findByRole('button', { name: 'Clear Actual Start' }));
    await user.type(screen.getByLabelText('Actual Start'), '9:42 AM');
    await user.click(screen.getAllByRole('button', { name: /save changes/i })[0]!);

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ timeStarted: '2026-10-10T14:42:00.000Z' })
    );
  });
});
