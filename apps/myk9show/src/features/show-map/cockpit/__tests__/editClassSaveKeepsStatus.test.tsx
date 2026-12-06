import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASS_STATUS } from '@myk9/core';

import { render } from '@/test/utils/testUtils';
import { applyManualClassStatus } from '@/services/show-day/classStatusMutations';
import { SecretaryCockpit } from '../SecretaryCockpit';
import type { SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

/**
 * MYK9-2379: the real cockpit, the real Edit class dialog and panel, and the real Show day
 * settings. A live status change, then Save Changes: the saved patch must not carry the panel's
 * older status back over it. Only the replica read that opens the panel, and the writes, are faked.
 */
vi.mock('@/components/shows/tabs/useClassRowActions', async () =>
  (await import('./editClassSettingsStub')).classRowActionsStub(false, {
    element: 'Exterior',
    level: 'Excellent',
    section: '',
    judgeId: 'judge-1',
    judgeName: 'Jane Judge',
    status: 'Upcoming',
    entries: 4,
    allowsWaitlist: false,
  })
);
const saveClass = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/hooks/useClassEditActions', () => ({ useClassEditActions: () => ({ saveClass }) }));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({ updateClass: vi.fn() }),
}));
vi.mock('@/services/show-day/classStatusMutations', () => ({
  applyManualClassStatus: vi.fn(async () => undefined),
}));
vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: null }),
}));
vi.mock('@/hooks/useClassRequirements', () => ({
  useClassRequirements: () => ({ autoFill: undefined }),
}));
const showQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useShowsDatabase', () => ({ useShowQuery: showQuery }));
const judgesQuery = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: judgesQuery,
}));
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment: vi.fn() }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [
    {
      id: 'class-1',
      trialId: 'trial-1',
      name: 'Exterior Excellent',
      classOrder: 0,
      scheduledStart: '9:00 AM',
      lifecycle: 'not-started',
      entryCount: 4,
      scoredCount: 0,
      judgeName: 'Jane Judge',
      judgeId: 'judge-1',
      entryRows: [],
      attention: [],
      actions: [],
      paperwork: [],
    },
  ],
};

describe('Edit class from Show Desk: Show day is a draft until Save Changes (MYK9-2379, MYK9-2805)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    showQuery.mockReturnValue({ data: { id: 'show-1', organization: 'AKC' } });
    judgesQuery.mockReturnValue({ data: [] });
  });

  async function openPanel() {
    render(<SecretaryCockpit snapshot={snapshot} canManageShow onCommand={vi.fn()} />, {
      initialRoute: '/shows/show-1',
    });
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Edit class Exterior Excellent' }));
    const panel = await screen.findByRole('dialog', { name: 'Edit Class' });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    const pickStatus = async () => {
      await user.click(
        within(panel).getByRole('button', {
          name: /^Status: .*Change status of Exterior Excellent$/,
        })
      );
      await user.click(await screen.findByRole('menuitem', { name: 'In progress' }));
    };
    return { panel, user, pickStatus };
  }

  it('writes nothing on the pick, enables Save Changes, then writes the status at Save and not in the class patch', async () => {
    const { panel, user, pickStatus } = await openPanel();
    expect(within(panel).getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    expect(within(panel).queryByText(/save right away/i)).not.toBeInTheDocument();

    await pickStatus();

    expect(applyManualClassStatus).not.toHaveBeenCalled();
    expect(within(panel).getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    await user.click(within(panel).getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(applyManualClassStatus).toHaveBeenCalledWith('class-1', CLASS_STATUS.IN_PROGRESS)
    );
    // Nothing in the form changed, so there is no class patch to send at all.
    expect(saveClass).not.toHaveBeenCalled();
  });

  it('does not send the panel status back with a class detail edited beside the draft', async () => {
    const { panel, user, pickStatus } = await openPanel();
    await pickStatus();
    await user.click(within(panel).getByRole('switch', { name: 'Allow waitlist' }));
    await user.click(within(panel).getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(saveClass).toHaveBeenCalled());
    const patch = saveClass.mock.calls[0]![1] as Record<string, unknown>;
    expect(patch).toEqual(expect.objectContaining({ allowsWaitlist: true }));
    expect(patch).not.toHaveProperty('status');
    expect(patch).not.toHaveProperty('judgeId');
    await waitFor(() =>
      expect(applyManualClassStatus).toHaveBeenCalledWith('class-1', CLASS_STATUS.IN_PROGRESS)
    );
  });

  it('asks "Discard changes?" on Cancel and writes nothing when they are discarded', async () => {
    const { panel, user, pickStatus } = await openPanel();
    await pickStatus();

    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    const ask = await screen.findByRole('alertdialog');
    expect(within(ask).getByText('Discard changes?')).toBeInTheDocument();
    await user.click(within(ask).getByRole('button', { name: 'Discard changes' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit Class' })).not.toBeInTheDocument()
    );
    expect(applyManualClassStatus).not.toHaveBeenCalled();
    expect(saveClass).not.toHaveBeenCalled();
  });

  it('shows the stored status again after the changes are discarded and the class is reopened', async () => {
    const { panel, user, pickStatus } = await openPanel();
    await pickStatus();
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    await user.click(
      await within(await screen.findByRole('alertdialog')).findByRole('button', {
        name: 'Discard changes',
      })
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Edit Class' })).not.toBeInTheDocument()
    );

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Edit class Exterior Excellent' }));
    const reopened = await screen.findByRole('dialog', { name: 'Edit Class' });

    expect(
      within(reopened).getByRole('button', { name: /^Status: Not started\. Change status/ })
    ).toBeInTheDocument();
    expect(within(reopened).getByRole('button', { name: 'Save Changes' })).toBeDisabled();
  });
});
