import { screen, within } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from '../SecretaryCockpit';
import type { SecretaryCockpitClass, SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

// jsdom has no layout: unmeasured is the stacked layout.
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: null }),
}));

// The class settings sit in Edit class (MYK9-2379); it is open from the start here.
vi.mock('@/components/shows/tabs/useClassRowActions', async () =>
  (await import('./editClassSettingsStub')).classRowActionsStub(true)
);
vi.mock('@/components/shows/tabs/SetupClassDialogs', async () => ({
  SetupClassDialogs: (await import('./editClassSettingsStub')).SetupClassDialogsStub,
}));

const showQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useShowsDatabase', () => ({ useShowQuery: showQuery }));

const judgesQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: judgesQuery,
}));

const upsertClassJudgeAssignment = vi.hoisted(() => vi.fn());
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment }));

const JANE = {
  id: 'judge-1',
  firstName: 'Jane',
  lastName: 'Judge',
  judgeQualifications: [{ status: 'Active', organization: 'AKC' }],
};
const BOB = {
  id: 'judge-2',
  firstName: 'Bob',
  lastName: 'Barker',
  judgeQualifications: [{ status: 'Active', organization: 'AKC' }],
};
// Qualified for another registry only: an AKC show must not offer her.
const UMA = {
  id: 'judge-3',
  firstName: 'Uma',
  lastName: 'Ukc',
  judgeQualifications: [{ status: 'Active', organization: 'UKC' }],
};

const classOf = (overrides: Partial<SecretaryCockpitClass>): SecretaryCockpitClass => ({
  id: 'class-1',
  trialId: 'trial-1',
  name: 'Container Novice',
  classOrder: 0,
  lifecycle: 'not-started',
  entryCount: 10,
  scoredCount: 0,
  judgeName: null,
  judgeId: null,
  entryRows: [],
  attention: [],
  actions: [],
  paperwork: [],
  ...overrides,
});

const snapshotOf = (cls: SecretaryCockpitClass): SecretaryCockpitSnapshot => ({
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [cls],
});

const renderCockpit = (cls: SecretaryCockpitClass, canManageShow = true) =>
  render(
    <SecretaryCockpit
      snapshot={snapshotOf(cls)}
      canManageShow={canManageShow}
      onCommand={vi.fn()}
    />,
    { initialRoute: '/shows/show-1' }
  );

const header = () => screen.getByTestId('focused-class-header');
const scheduleRow = () => document.getElementById('cockpit-anchor-class-1') as HTMLElement;

describe('class panel judge picker (MYK9-1323, in Edit class since MYK9-2379)', () => {
  beforeEach(() => {
    showQuery.mockReturnValue({ data: { id: 'show-1', organization: 'AKC' } });
    judgesQuery.mockReturnValue({ data: [JANE, BOB] });
    upsertClassJudgeAssignment.mockReset();
    upsertClassJudgeAssignment.mockResolvedValue(undefined);
  });

  const JANE_NAME = { name: 'Jane Judge', firstName: 'Jane', lastName: 'Judge' };

  it("assigns the picked judge, with the judge's name, to the focused class", async () => {
    const { user } = renderCockpit(classOf({}));

    await user.click(screen.getByRole('combobox', { name: 'Judge for Container Novice' }));
    await user.click(await screen.findByRole('option', { name: 'Jane Judge' }));

    // A pick is a draft: nothing is written until Save Changes (MYK9-2805).
    expect(upsertClassJudgeAssignment).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    // The name rides with the id onto the local class row (MYK9-1327): the row never reads
    // "Judge not set" or the previous judge while it waits for the server.
    await vi.waitFor(() => expect(upsertClassJudgeAssignment).toHaveBeenCalledTimes(1));
    expect(upsertClassJudgeAssignment).toHaveBeenCalledWith(
      'show-1',
      'class-1',
      'judge-1',
      JANE_NAME
    );
  });

  it("offers only judges qualified for the show's registry", async () => {
    judgesQuery.mockReturnValue({ data: [JANE, BOB, UMA] });
    const { user } = renderCockpit(classOf({}));

    await user.click(screen.getByRole('combobox', { name: 'Judge for Container Novice' }));

    expect(await screen.findByRole('option', { name: 'Jane Judge' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Bob Barker' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Uma Ukc' })).not.toBeInTheDocument();
  });

  it('shows whatever judge the class row carries, in the panel and on the schedule row', () => {
    // The row is the one source: no override is held on top of it, so another device's change
    // (reassign, clear, or back again) reaches the picker as well as the schedule row.
    const picker = () => screen.getByRole('combobox', { name: 'Judge for Container Novice' });
    const rowWith = (judge: Partial<SecretaryCockpitClass>) => (
      <SecretaryCockpit snapshot={snapshotOf(classOf(judge))} canManageShow onCommand={vi.fn()} />
    );
    const { rerender } = renderCockpit(classOf({ judgeId: 'judge-2', judgeName: 'Bob Barker' }));
    expect(scheduleRow()).toHaveTextContent('Bob Barker');
    expect(picker()).toHaveTextContent('Bob Barker');

    rerender(rowWith({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));
    expect(scheduleRow()).toHaveTextContent('Jane Judge');
    expect(scheduleRow()).not.toHaveTextContent('Bob Barker');
    expect(picker()).toHaveTextContent('Jane Judge');

    rerender(rowWith({ judgeId: null, judgeName: null }));
    expect(picker()).toHaveTextContent('Unassigned');
    expect(picker()).not.toHaveTextContent('Jane Judge');

    rerender(rowWith({ judgeId: 'judge-2', judgeName: 'Bob Barker' }));
    expect(picker()).toHaveTextContent('Bob Barker');
  });

  it("a local clear holds no override: another device's reassignment still shows", async () => {
    const picker = () => screen.getByRole('combobox', { name: 'Judge for Container Novice' });
    const rowWith = (judge: Partial<SecretaryCockpitClass>) => (
      <SecretaryCockpit snapshot={snapshotOf(classOf(judge))} canManageShow onCommand={vi.fn()} />
    );
    const { user, rerender, unmount } = renderCockpit(
      classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' })
    );

    await user.click(picker());
    await user.click(await screen.findByRole('option', { name: 'Unassigned' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await vi.waitFor(() =>
      expect(upsertClassJudgeAssignment).toHaveBeenCalledWith('show-1', 'class-1', 'TBD', undefined)
    );
    // The write clears the local class row (MYK9-1327); the cockpit is handed that row.
    rerender(rowWith({ judgeId: null, judgeName: null }));
    expect(picker()).toHaveTextContent('Unassigned');

    rerender(rowWith({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));
    expect(picker()).toHaveTextContent('Jane Judge');

    // And across a remount (the panel moving layouts, or the page reopened).
    unmount();
    const second = renderCockpit(classOf({ judgeId: null, judgeName: null }));
    expect(picker()).toHaveTextContent('Unassigned');
    second.rerender(rowWith({ judgeId: 'judge-2', judgeName: 'Bob Barker' }));
    expect(picker()).toHaveTextContent('Bob Barker');
  });

  it('writes the judge while offline: the write is local and replicated, not parked', async () => {
    const { user } = renderCockpit(classOf({}));
    onlineManager.setOnline(false);
    try {
      await user.click(screen.getByRole('combobox', { name: 'Judge for Container Novice' }));
      await user.click(await screen.findByRole('option', { name: 'Jane Judge' }));
      await user.click(screen.getByRole('button', { name: 'Save Changes' }));

      await vi.waitFor(() =>
        expect(upsertClassJudgeAssignment).toHaveBeenCalledWith(
          'show-1',
          'class-1',
          'judge-1',
          JANE_NAME
        )
      );
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('reads the judge list refreshing only when stale on the show home', () => {
    renderCockpit(classOf({}));

    expect(judgesQuery).toHaveBeenCalledWith(true, 'when-stale');
  });

  it('keeps the picker when a background refetch fails but the list is cached', () => {
    judgesQuery.mockReturnValue({ data: [JANE, BOB], isError: true });
    renderCockpit(classOf({}));

    expect(screen.getByRole('combobox', { name: 'Judge for Container Novice' })).toBeVisible();
  });

  it('says a judge is assigned, not "not set", when the name has not resolved', () => {
    judgesQuery.mockReturnValue({ data: undefined });
    renderCockpit(classOf({ judgeId: 'judge-9', judgeName: null }));

    const settings = screen.getByRole('dialog', { name: 'Edit Class' });
    expect(within(settings).getByText('Judge assigned')).toBeVisible();
  });

  it("sends 'TBD' when the judge is unassigned", async () => {
    const { user } = renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    await user.click(screen.getByRole('combobox', { name: 'Judge for Container Novice' }));
    await user.click(await screen.findByRole('option', { name: 'Unassigned' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await vi.waitFor(() =>
      expect(upsertClassJudgeAssignment).toHaveBeenCalledWith('show-1', 'class-1', 'TBD', undefined)
    );
  });

  it('does not repeat the judge in the header facts: the schedule card says it', () => {
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    expect(header()).not.toHaveTextContent('Judge Jane Judge');
    expect(screen.getByRole('combobox', { name: 'Judge for Container Novice' })).toBeVisible();
  });

  it('shows a viewer who cannot manage the show the judge as a fact, with no picker', () => {
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }), false);

    expect(header()).toHaveTextContent('Judge Jane Judge');
    expect(screen.queryByRole('combobox', { name: /^Judge for/ })).not.toBeInTheDocument();
  });

  it('leaves a started class to the panel own Judge field: no live control, no lock message', () => {
    renderCockpit(
      classOf({ lifecycle: 'in-progress', judgeId: 'judge-1', judgeName: 'Jane Judge' })
    );

    const panel = screen.getByRole('dialog', { name: 'Edit Class' });
    expect(screen.queryByRole('combobox', { name: /^Judge for/ })).not.toBeInTheDocument();
    expect(within(panel).queryByText('Judge')).not.toBeInTheDocument();
    expect(panel).toHaveAttribute('data-live-judge', 'false');
    expect(screen.queryByText(/Use Edit class/)).not.toBeInTheDocument();
  });

  it('does the same for a class whose status still reads not-started but already has a scored dog', () => {
    renderCockpit(classOf({ scoredCount: 1, judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    const panel = screen.getByRole('dialog', { name: 'Edit Class' });
    expect(screen.queryByRole('combobox', { name: /^Judge for/ })).not.toBeInTheDocument();
    expect(panel).toHaveAttribute('data-live-judge', 'false');
  });

  it('points at adding a judge when none are available and none is assigned', () => {
    judgesQuery.mockReturnValue({ data: [] });
    renderCockpit(classOf({}));

    expect(screen.getByText('No judges are available to assign to this class yet.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Add a judge' })).toBeVisible();
  });

  it("shows the judge's name, not a picker, while the judge list is still loading", () => {
    judgesQuery.mockReturnValue({ data: undefined });
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    expect(screen.queryByRole('combobox', { name: /^Judge for/ })).not.toBeInTheDocument();
    const settings = screen.getByRole('dialog', { name: 'Edit Class' });
    expect(within(settings).getByText('Jane Judge')).toBeVisible();
  });

  it('treats a judge read paused offline as unavailable', async () => {
    judgesQuery.mockReturnValue({ data: undefined, fetchStatus: 'paused' });
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    expect(await screen.findByText(/couldn.t load the judge list/i)).toBeVisible();
  });

  it("treats the show's read paused offline as unavailable too", async () => {
    showQuery.mockReturnValue({ data: undefined, fetchStatus: 'paused' });
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    expect(await screen.findByText(/couldn.t load the judge list/i)).toBeVisible();
  });

  it('says the judge list could not load instead of offering an empty picker', () => {
    judgesQuery.mockReturnValue({ data: undefined, isError: true });
    renderCockpit(classOf({ judgeId: 'judge-1', judgeName: 'Jane Judge' }));

    expect(screen.queryByRole('combobox', { name: /^Judge for/ })).not.toBeInTheDocument();
    expect(screen.getByText(/couldn.t load the judge list/i)).toBeVisible();
  });
});
