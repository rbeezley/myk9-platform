import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  syncShowDates: vi.fn(),
  getTrial: vi.fn(),
  updateTrial: vi.fn(),
}));

vi.mock('../deriveShowDatesFromTrials', () => ({ syncReplicatedShowDates: mocks.syncShowDates }));
vi.mock('@/services/replication', () => ({
  replicatedTrialsTable: {
    get: mocks.getTrial,
    updateTrial: mocks.updateTrial,
  },
  replicatedClassesTable: {},
}));

import { useTrialStore } from '../trialStore';
import type { SyncableTrial } from '../trial-store-types';

function seedTrial(name: string, trialNumber: string) {
  mocks.getTrial.mockResolvedValue({
    id: 't2',
    showId: 'show-1',
    name,
    date: '2026-12-06',
    trialNumber,
    _version: 1,
  });
  useTrialStore.setState({
    trials: [
      {
        id: 't2',
        showId: 'show-1',
        name,
        trialDate: '2026-12-06',
        trialNumber,
      } as SyncableTrial,
    ],
  });
}

describe('trialStore keeps the wizard day label in trial_number current (MYK9-2706)', () => {
  beforeEach(() => {
    useTrialStore.setState(useTrialStore.getInitialState(), true);
    Object.values(mocks).forEach(mock => mock.mockReset());
  });

  it('moves trial_number with the name when it still holds the wizard default', async () => {
    seedTrial('Sunday Trial 2', 'Sunday Trial 2');
    await useTrialStore
      .getState()
      .updateTrial('t2', { name: 'Monday Trial 2', trialDate: '2026-12-07' }, 'user-1');

    expect(mocks.updateTrial).toHaveBeenCalledWith(
      't2',
      expect.objectContaining({
        name: 'Monday Trial 2',
        date: '2026-12-07',
        trialNumber: 'Monday Trial 2',
      })
    );
    expect(useTrialStore.getState().trials[0]?.trialNumber).toBe('Monday Trial 2');
  });

  it('also follows when the panel resends the unchanged trial_number', async () => {
    seedTrial('Sunday Trial 2', 'Sunday Trial 2');
    await useTrialStore
      .getState()
      .updateTrial(
        't2',
        { name: 'Monday Trial 2', trialDate: '2026-12-07', trialNumber: 'Sunday Trial 2' },
        'user-1'
      );

    expect(mocks.updateTrial).toHaveBeenCalledWith(
      't2',
      expect.objectContaining({ trialNumber: 'Monday Trial 2' })
    );
  });

  it.each(['1', 'Trial 2', 'T-2025-001', '2024-001'])(
    'leaves a registry or hand-typed number %j alone',
    async number => {
      seedTrial('Sunday Trial 2', number);
      await useTrialStore.getState().updateTrial('t2', { name: 'Monday Trial 2' }, 'user-1');

      const sent = mocks.updateTrial.mock.calls[0]?.[1] as Record<string, unknown>;
      expect(sent).not.toHaveProperty('trialNumber');
    }
  );

  it('leaves a number the secretary set in the same save alone', async () => {
    seedTrial('Sunday Trial 2', 'Sunday Trial 2');
    await useTrialStore
      .getState()
      .updateTrial('t2', { name: 'Monday Trial 2', trialNumber: '2' }, 'user-1');

    expect(mocks.updateTrial).toHaveBeenCalledWith(
      't2',
      expect.objectContaining({ trialNumber: '2' })
    );
  });

  it('re-labels name and number when only the date moves to another weekday', async () => {
    seedTrial('Sunday Trial 2', 'Sunday Trial 2');
    await useTrialStore.getState().updateTrial('t2', { trialDate: '2026-12-07' }, 'user-1');

    expect(mocks.updateTrial).toHaveBeenCalledWith(
      't2',
      expect.objectContaining({
        date: '2026-12-07',
        name: 'Monday Trial 2',
        trialNumber: 'Monday Trial 2',
      })
    );
    expect(useTrialStore.getState().trials[0]?.name).toBe('Monday Trial 2');
  });

  it('does not undo an explicit rename when a later save resends the unchanged date', async () => {
    seedTrial('Monday Trial 2', 'Monday Trial 2');
    await useTrialStore
      .getState()
      .updateTrial('t2', { trialDate: '2026-12-06', plannedStartTime: '09:00' }, 'user-1');

    const sent = mocks.updateTrial.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('name');
    expect(sent).not.toHaveProperty('trialNumber');
  });

  it('picks an unused ordinal when the destination day already has that label', async () => {
    seedTrial('Sunday Trial 1', 'Sunday Trial 1');
    useTrialStore.setState({
      trials: [
        ...useTrialStore.getState().trials,
        {
          id: 't9',
          showId: 'show-1',
          name: 'Monday Trial 1',
          trialDate: '2026-12-07',
          trialNumber: 'Monday Trial 1',
        } as SyncableTrial,
      ],
    });
    await useTrialStore.getState().updateTrial('t2', { trialDate: '2026-12-07' }, 'user-1');

    expect(mocks.updateTrial).toHaveBeenCalledWith(
      't2',
      expect.objectContaining({ name: 'Monday Trial 2', trialNumber: 'Monday Trial 2' })
    );
  });

  it('keeps the label when the date moves within the same weekday', async () => {
    seedTrial('Sunday Trial 2', 'Sunday Trial 2');
    await useTrialStore.getState().updateTrial('t2', { trialDate: '2026-12-13' }, 'user-1');

    const sent = mocks.updateTrial.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('trialNumber');
    expect(sent).not.toHaveProperty('name');
  });

  it('leaves a custom name and its number alone when the date moves', async () => {
    seedTrial('Novice Trial', 'Novice Trial');
    await useTrialStore.getState().updateTrial('t2', { trialDate: '2026-12-07' }, 'user-1');

    const sent = mocks.updateTrial.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('trialNumber');
    expect(sent).not.toHaveProperty('name');
  });

  it('leaves a registry number alone when the date moves', async () => {
    seedTrial('Sunday Trial 2', '1');
    await useTrialStore.getState().updateTrial('t2', { trialDate: '2026-12-07' }, 'user-1');

    const sent = mocks.updateTrial.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(sent).not.toHaveProperty('trialNumber');
    expect(sent).not.toHaveProperty('name');
  });
});
