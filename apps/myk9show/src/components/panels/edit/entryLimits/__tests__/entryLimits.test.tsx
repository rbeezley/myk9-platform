import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { StagedCardsHarness } from '@/test/utils/stagedCardsHarness';
import type { Trial } from '@/components/trials/types/trial.types';

const h = vi.hoisted(() => ({
  updateTrial: vi.fn(),
  updateClass: vi.fn(),
  classRows: [] as Array<Record<string, unknown>>,
  saveJudgeDays: vi.fn(),
  judgeRows: [] as unknown[] | null,
  online: true,
}));

vi.mock('@/services/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/replication')>()),
  replicatedTrialsTable: { updateTrial: h.updateTrial },
  replicatedClassesTable: { updateClass: h.updateClass },
}));
vi.mock('@/hooks/queries/useTrialEntries', () => ({
  useTrialEntries: () => ({ data: [] }),
}));
vi.mock('@/hooks/queries/useShowClassRows', () => ({
  useShowClassRows: () => ({ data: h.classRows, isSuccess: true, isError: false }),
}));
vi.mock('../useJudgeDayLimits', () => ({
  useJudgeDayLimits: () => ({
    rows: h.judgeRows,
    defaultLimit: 125,
    isOnline: h.online,
    failed: false,
    save: h.saveJudgeDays,
  }),
}));

import { ClassLimitsGroup } from '../ClassLimitsGroup';
import { JudgeDayLimitsGroup } from '../JudgeDayLimitsGroup';
import { changedLimits, isLimitText } from '../limitText';
import { TrialLimitsGroup } from '../TrialLimitsGroup';

const TRIAL = {
  id: 't1',
  name: 'Saturday',
  trialNumber: '1',
  trialDate: '2027-03-06',
  maxTotalEntries: 80,
} as unknown as Trial;

const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
const type = (name: string | RegExp, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });

describe('entry limit boxes (MYK9-3700)', () => {
  it('take only a whole number from 1, or nothing', () => {
    expect(['', '1', '125', '99999'].every(isLimitText)).toBe(true);
    expect(['0', '-1', '1.5', '1e3', '100000', 'ten'].some(isLimitText)).toBe(false);
  });

  it('report only what differs from the stored limits', () => {
    expect(
      changedLimits(
        new Map([
          ['a', '10'],
          ['b', ''],
          ['c', '5'],
          ['gone', '2'],
        ]),
        new Map([
          ['a', 10],
          ['b', 4],
          ['c', null],
        ])
      )
    ).toEqual([
      ['b', null],
      ['c', 5],
    ]);
  });
});

describe('Entry limits writes (MYK9-3700)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.online = true;
    h.classRows = [
      { id: 'c1', trial_id: 't1', name: 'Novice A', max_entries: 30 },
      { id: 'c2', trial_id: 't1', name: 'Novice B', max_entries: null },
    ];
    h.judgeRows = [
      { key: 'j1|sat', judgeId: 'j1', judgeName: 'Ann', date: '2027-03-06', entries: 3, own: null },
      { key: 'j1|sun', judgeId: 'j1', judgeName: 'Ann', date: '2027-03-07', entries: 1, own: null },
    ];
  });

  it('gives one day of a judge its own limit and leaves the other on the show number', async () => {
    render(
      <StagedCardsHarness>
        <JudgeDayLimitsGroup showId="s1" />
      </StagedCardsHarness>
    );
    type(/Entry limit for Ann on .*7/, '60');
    save();
    await waitFor(() =>
      expect(h.saveJudgeDays).toHaveBeenCalledWith({
        defaultLimit: null,
        days: [{ judgeId: 'j1', date: '2027-03-07', limit: 60 }],
      })
    );
  });

  it('keeps an unsaved judge-day, and holds Save, when the connection drops', async () => {
    const view = () => (
      <StagedCardsHarness>
        <JudgeDayLimitsGroup showId="s1" />
      </StagedCardsHarness>
    );
    const { rerender } = render(view());
    type(/Entry limit for Ann on .*7/, '60');

    h.online = false;
    h.judgeRows = null;
    rerender(view());
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    save();
    expect(h.saveJudgeDays).not.toHaveBeenCalled();
  });

  it('counts a box put back to its stored number as unchanged, offline too', () => {
    const view = () => (
      <StagedCardsHarness>
        <JudgeDayLimitsGroup showId="s1" />
      </StagedCardsHarness>
    );
    const { rerender } = render(view());
    type(/Entry limit for Ann on .*7/, '60');
    type(/Entry limit for Ann on .*7/, '');
    type(/^Each judge, each day/, '12');
    type(/^Each judge, each day/, '125');

    h.online = false;
    h.judgeRows = null;
    rerender(view());
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('keeps the typed number when the save is refused, and sends it again', async () => {
    h.saveJudgeDays.mockRejectedValueOnce(new Error('denied'));
    render(
      <StagedCardsHarness>
        <JudgeDayLimitsGroup showId="s1" />
      </StagedCardsHarness>
    );
    type(/Entry limit for Ann on .*7/, '60');
    save();
    await waitFor(() => expect(h.saveJudgeDays).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('textbox', { name: /Entry limit for Ann on .*7/ })).toHaveValue('60');
    save();
    await waitFor(() => expect(h.saveJudgeDays).toHaveBeenCalledTimes(2));
    expect(h.saveJudgeDays.mock.calls[1]).toEqual(h.saveJudgeDays.mock.calls[0]);
  });

  it('drops a typed number for a judge-day that is no longer assigned', () => {
    const view = () => (
      <StagedCardsHarness>
        <JudgeDayLimitsGroup showId="s1" />
      </StagedCardsHarness>
    );
    const { rerender } = render(view());
    type(/Entry limit for Ann on .*7/, '60');

    h.judgeRows = [h.judgeRows![0]];
    rerender(view());
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('clears a trial limit when its box is emptied', async () => {
    render(
      <StagedCardsHarness>
        <TrialLimitsGroup showId="s1" trials={[TRIAL]} />
      </StagedCardsHarness>
    );
    type(/Entry limit for/, '');
    save();
    await waitFor(() =>
      expect(h.updateTrial).toHaveBeenCalledWith('t1', { maxTotalEntries: undefined })
    );
  });

  it("never writes a trial or class box that was put back over another secretary's number", () => {
    const view = (trialLimit: number) => (
      <StagedCardsHarness>
        <TrialLimitsGroup showId="s1" trials={[{ ...TRIAL, maxTotalEntries: trialLimit }]} />
        <ClassLimitsGroup showId="s1" trials={[TRIAL]} />
      </StagedCardsHarness>
    );
    const { rerender } = render(view(80));
    fireEvent.click(screen.getByRole('button', { name: /2 classes/ }));
    type(/Entry limit for Saturday/, '90');
    type(/Entry limit for Saturday/, '80');
    type(/Entry limit for Novice A/, '40');
    type(/Entry limit for Novice A/, '30');

    h.classRows = [{ id: 'c1', trial_id: 't1', name: 'Novice A', max_entries: 35 }];
    rerender(view(100));
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });

  it('fills only the classes with no limit, and writes only those', async () => {
    render(
      <StagedCardsHarness>
        <ClassLimitsGroup showId="s1" trials={[TRIAL]} />
      </StagedCardsHarness>
    );
    fireEvent.click(screen.getByRole('button', { name: /2 classes · 1 with a limit/ }));
    type(/Fill empty classes in/, '20');
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
    save();
    await waitFor(() => expect(h.updateClass).toHaveBeenCalledWith('c2', { maxEntries: 20 }));
    expect(h.updateClass).toHaveBeenCalledTimes(1);
  });
});
