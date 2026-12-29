import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';

import { AssignJudgesPanel } from './AssignJudgesPanel';
import type { AssignJudgesRequest } from './assignJudgesTypes';
import type { AssignableClass, AssignableTrial } from './useAssignJudgesData';

const upsert = vi.hoisted(() => vi.fn());
const saveShow = vi.hoisted(() => vi.fn());
const data = vi.hoisted(() => ({ trials: [] as unknown[] }));
const onShow = vi.hoisted(() => ({ ids: [] as string[] }));
const directory = vi.hoisted(() => ({
  status: 'ready' as 'ready' | 'error',
  names: undefined as { name: string } | undefined,
}));
const capacity = vi.hoisted(() => ({ judgeDays: [] as unknown[], isKnown: false }));

vi.mock('./useAssignJudgesData', () => ({
  useAssignJudgesData: () => ({ ...data, loading: false, failed: false, retry: vi.fn() }),
}));
vi.mock('./useShowJudgeIds', () => ({ useShowJudgeIds: () => ({ data: onShow.ids }) }));
vi.mock('@/hooks/queries/useJudgeDayCapacity', () => ({
  judgeDayCapacityKey: (showId: string) => ['judge-day-capacity', showId],
  useJudgeDayCapacity: () => ({ ...capacity, isPaused: false, error: null }),
}));
vi.mock('@/services/database/judges', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/judges')>()),
  upsertClassJudgeAssignment: upsert,
  saveShowJudgeChanges: saveShow,
}));

const judge = (id: string, firstName: string, lastName: string, number: string) => ({
  id,
  firstName,
  lastName,
  judgeQualifications: [
    { status: 'Active', organization: 'AKC', judgeNumber: number },
    // The same record twice, as the data holds it: the number is named once.
    { status: 'Active', organization: 'AKC', judgeNumber: number },
  ],
});

vi.mock('@/components/classes/useClassJudgeAssignment', () => ({
  useClassJudgeAssignment: () => ({
    availableJudges: [
      { id: 'pat', name: 'Pat Donovan' },
      { id: 'robin', name: 'Robin Alvarez' },
    ],
    judges: [
      judge('pat', 'Pat', 'Donovan', 'SW-1002'),
      judge('robin', 'Robin', 'Alvarez', 'SW-2000'),
    ],
    showOrganization: 'AKC',
    judgeListStatus: directory.status,
    judgeNamesFor: () => directory.names,
  }),
}));

const classOf = (
  id: string,
  name: string,
  overrides: Partial<AssignableClass> = {}
): AssignableClass => ({
  id,
  trialId: 't1',
  name,
  judgeId: null,
  judgeName: null,
  lifecycle: 'not-started',
  actualStart: null,
  entryCount: 5,
  scoredCount: 0,
  seatCount: 5,
  ...overrides,
});

const trial: AssignableTrial = {
  id: 't1',
  date: '2027-02-11',
  number: 'Trial 1',
  classes: [
    classOf('a', 'Container Novice A', { judgeId: 'pat', judgeName: 'Pat Donovan' }),
    classOf('b', 'Buried Master'),
    classOf('c', 'Interior Novice', { lifecycle: 'in-progress' }),
  ],
};

function open(request: AssignJudgesRequest = {}) {
  const onClose = vi.fn();
  const utils = render(
    <AssignJudgesPanel showId="show-1" showName="Heartland" request={request} onClose={onClose} />
  );
  return { ...utils, onClose, panel: screen.getByRole('dialog', { name: 'Assign judges' }) };
}

const tick = (name: string) => screen.getByRole('checkbox', { name });

describe('Assign judges panel (MYK9-3698)', () => {
  beforeEach(() => {
    upsert.mockReset().mockResolvedValue(undefined);
    saveShow.mockReset().mockResolvedValue(undefined);
    data.trials = [trial];
    onShow.ids = ['pat'];
    directory.status = 'ready';
    directory.names = undefined;
    capacity.judgeDays = [];
    capacity.isKnown = false;
  });

  it('says what to do, and marks the classes with no judge', () => {
    const { panel } = open();

    expect(panel).toHaveTextContent('Tick classes, pick a judge at the bottom, then press Assign.');
    expect(within(panel).getByRole('button', { name: 'No judge yet (2)' })).toBeInTheDocument();
    expect(panel).toHaveTextContent('Buried MasterNo judge');
    expect(within(panel).getByRole('button', { name: 'Tick classes to assign' })).toBeDisabled();
  });

  it('assigns the picked judge to the ticked classes, never to a started one', async () => {
    const { user, panel } = open();
    await user.click(tick('Select all in Trial 1 · Thu, February 11'));
    await user.click(within(panel).getByRole('button', { name: /^Pat Donovan/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 2 classes' }));

    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(upsert).toHaveBeenCalledWith('show-1', 'a', 'pat', undefined);
    expect(upsert).toHaveBeenCalledWith('show-1', 'b', 'pat', undefined);
    expect(tick('Interior Novice')).toHaveAttribute('aria-disabled', 'true');
    // Already on the show, so the show's judge list is left alone.
    expect(saveShow).not.toHaveBeenCalled();
  });

  it('lists only judges on the show, and adds another one to it before assigning', async () => {
    const { user, panel } = open({ classIds: ['b'] });
    expect(within(panel).queryByRole('button', { name: /^Robin Alvarez/ })).toBeNull();

    await user.click(within(panel).getByRole('button', { name: 'Add another judge' }));
    await user.type(within(panel).getByLabelText('Search by name or number'), '2000');
    await user.click(within(panel).getByRole('button', { name: /^Robin Alvarez.*AKC #SW-2000$/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 1 class' }));

    await waitFor(() => expect(upsert).toHaveBeenCalledWith('show-1', 'b', 'robin', undefined));
    expect(saveShow).toHaveBeenCalledWith('show-1', [], [{ judgeId: 'robin' }]);
  });

  it('lists a judge ticked in Edit show but not saved, and saves them on Assign', async () => {
    const { user, panel } = open({
      classIds: ['b'],
      extraJudges: [{ judgeId: 'robin', judgeName: 'Robin Alvarez' }],
    });
    await user.click(within(panel).getByRole('button', { name: /^Robin Alvarez/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 1 class' }));

    await waitFor(() =>
      expect(saveShow).toHaveBeenCalledWith('show-1', [], [{ judgeId: 'robin' }])
    );
  });

  it('assigns nothing when the judge cannot be added to the show', async () => {
    saveShow.mockRejectedValue(new Error('offline queue full'));
    const { user, panel } = open({
      classIds: ['b'],
      extraJudges: [{ judgeId: 'robin', judgeName: 'Robin Alvarez' }],
    });
    await user.click(within(panel).getByRole('button', { name: /^Robin Alvarez/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 1 class' }));

    await waitFor(() => expect(saveShow).toHaveBeenCalled());
    expect(upsert).not.toHaveBeenCalled();
  });

  it('can take the judge off the ticked classes', async () => {
    const { user, panel } = open({ classIds: ['a'] });
    await user.click(within(panel).getByRole('button', { name: 'No judge (remove)' }));
    await user.click(within(panel).getByRole('button', { name: 'Remove judge from 1 class' }));

    await waitFor(() => expect(upsert).toHaveBeenCalledWith('show-1', 'a', 'TBD', undefined));
  });

  it('starts on the classes with no judge when asked to, and hides the rest', () => {
    open({ filter: 'unassigned' });

    expect(screen.getByRole('checkbox', { name: 'Buried Master' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Container Novice A' })).toBeNull();
  });

  it('closes without writing anything', async () => {
    const { user, panel, onClose } = open({ classIds: ['b'] });
    await user.click(within(panel).getAllByRole('button', { name: 'Close' }).at(-1)!);

    expect(onClose).toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });

  it('drops the picked judge when the secretary goes looking for another', async () => {
    const { user, panel } = open({ classIds: ['b'] });
    await user.click(within(panel).getByRole('button', { name: /^Pat Donovan/ }));
    await user.click(within(panel).getByRole('button', { name: 'Add another judge' }));

    expect(within(panel).getByRole('button', { name: 'Assign judge to 1 class' })).toBeDisabled();
  });

  it('tells the caller which judge it added to the show', async () => {
    const onJudgeAdded = vi.fn();
    const { user, panel } = open({
      classIds: ['b'],
      extraJudges: [{ judgeId: 'robin', judgeName: 'Robin Alvarez' }],
      onJudgeAdded,
    });
    await user.click(within(panel).getByRole('button', { name: /^Robin Alvarez/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 1 class' }));

    await waitFor(() =>
      expect(onJudgeAdded).toHaveBeenCalledWith({ judgeId: 'robin', judgeName: 'Robin Alvarez' })
    );
  });

  it('can still remove a judge when the judge list cannot load', async () => {
    directory.status = 'error';
    const { user, panel } = open({ classIds: ['a'] });
    expect(panel).toHaveTextContent("Judges can't load right now.");
    await user.click(within(panel).getByRole('button', { name: 'No judge (remove)' }));
    await user.click(within(panel).getByRole('button', { name: 'Remove judge from 1 class' }));

    await waitFor(() => expect(upsert).toHaveBeenCalledWith('show-1', 'a', 'TBD', undefined));
  });

  it("writes the judge's name, to ticked classes in both trials and no others", async () => {
    directory.names = { name: 'Pat Donovan' };
    data.trials = [
      trial,
      {
        id: 't2',
        date: '2027-02-12',
        number: '2',
        classes: [classOf('d', 'Exterior Novice', { trialId: 't2' })],
      },
    ];
    const { user, panel } = open({ classIds: ['b', 'd'] });
    await user.click(within(panel).getByRole('button', { name: /^Pat Donovan/ }));
    await user.click(within(panel).getByRole('button', { name: 'Assign judge to 2 classes' }));

    await waitFor(() => expect(upsert).toHaveBeenCalledTimes(2));
    expect(upsert).toHaveBeenCalledWith('show-1', 'b', 'pat', directory.names);
    expect(upsert).toHaveBeenCalledWith('show-1', 'd', 'pat', directory.names);
  });

  it("shows each judge's day against the daily limit, and how far over", () => {
    capacity.isKnown = true;
    capacity.judgeDays = [
      {
        judgeId: 'pat',
        showDate: '2027-02-11',
        capacity: 8,
        confirmedCount: 5,
        waitlistCount: 0,
        classIds: ['a'],
      },
    ];
    const { panel } = open({ classIds: ['b'] });

    expect(within(panel).getByRole('button', { name: /^Pat Donovan/ })).toHaveTextContent(
      '10 of 8 entries Thu, 2 over'
    );
  });
});
