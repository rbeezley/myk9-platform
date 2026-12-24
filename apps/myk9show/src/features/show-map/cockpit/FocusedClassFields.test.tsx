import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASS_STATUS } from '@myk9/core';

import { render } from '@/test/utils/testUtils';
import { applyManualClassStatus } from '@/services/show-day/classStatusMutations';
import { setRevisedExpectedStart } from '@/services/show-day/classTimingMutations';

import { STATUS_TIMING_HELP } from './ClassOperationalControls';
import { FocusedClassFields } from './FocusedClassFields';
import type { FocusedClassModel, SecretaryCockpitClass } from './secretaryCockpitTypes';
import { ShowDayHarness, harnessSettings } from './__tests__/showDayHarness';

vi.mock('@/services/show-day/classStatusMutations', () => ({
  applyManualClassStatus: vi.fn(async () => undefined),
}));
vi.mock('@/services/show-day/classTimingMutations', () => ({
  setRevisedExpectedStart: vi.fn(async () => undefined),
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderFields(
  props: {
    focused?: Partial<FocusedClassModel>;
    source?: Partial<SecretaryCockpitClass>;
    canManageShow?: boolean;
    judgeControl?: React.ReactNode;
  } = {}
) {
  const settings = harnessSettings({
    ...(props.focused && { focused: props.focused }),
    ...(props.source && { source: props.source }),
  });
  render(
    <ShowDayHarness settings={settings}>
      {draft => (
        <FocusedClassFields
          focused={settings.focused}
          sourceClass={settings.sourceClass}
          timeZone="America/Chicago"
          canManageShow={props.canManageShow ?? true}
          draft={draft}
          judgeControl={props.judgeControl}
        />
      )}
    </ShowDayHarness>
  );
}

const save = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Save changes' }));

// A submenu parks pointer-events: none on its parent while open, which user-event would refuse.
const statusUser = () => userEvent.setup({ pointerEventsCheck: 0 });
const openStatus = (user: ReturnType<typeof statusUser>) =>
  user.click(screen.getByRole('button', { name: /^Status: .*Change status of Container Novice$/ }));

describe('FocusedClassFields (MYK9-1867)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows the settings, with the judge control the cockpit supplies', () => {
    renderFields({ judgeControl: <span>Judge Judy</span> });

    for (const label of ['Status', 'Judge', 'Expected start']) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
    expect(screen.getByText('Judge Judy')).toBeInTheDocument();
    // Actual timing is the checklist's Class started step, not a setting here.
    expect(screen.queryByText('Actual timing')).toBeNull();
  });

  it('is read-only for someone who cannot manage the show', () => {
    renderFields({ canManageShow: false });

    expect(screen.getByText('Not started', { selector: 'span.font-semibold' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Change status/ })).toBeNull();
    expect(screen.getByText(/9:00/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /9:00/ })).toBeNull();
  });

  it.each([
    ['not-started', 'Not started'],
    ['in-progress', 'In progress'],
    ['complete', 'Complete'],
  ] as const)(
    'shows a %s class as the one status that cannot be picked again',
    async (lifecycle, label) => {
      renderFields({ focused: { lifecycle: { evidence: 'recorded', value: lifecycle } } });
      const user = statusUser();
      await openStatus(user);

      expect(await screen.findByRole('menuitem', { name: label })).toHaveAttribute(
        'aria-disabled',
        'true'
      );
      expect(screen.getByRole('menuitem', { name: 'Cancelled' })).not.toHaveAttribute(
        'aria-disabled',
        'true'
      );
    }
  );

  it('holds a routine status change as a draft and writes it at Save', async () => {
    renderFields();
    const user = statusUser();
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'In progress' }));

    // The field reads the draft, and nothing is written yet.
    expect(
      screen.getByRole('button', { name: /^Status: In progress\. Change status/ })
    ).toBeInTheDocument();
    expect(applyManualClassStatus).not.toHaveBeenCalled();
    await save(user);
    await waitFor(() =>
      expect(applyManualClassStatus).toHaveBeenCalledWith('class-1', CLASS_STATUS.IN_PROGRESS)
    );
  });

  it('writes nothing for a status picked and then put back to what is stored', async () => {
    renderFields();
    const user = statusUser();
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'In progress' }));
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Not started' }));
    await save(user);

    expect(applyManualClassStatus).not.toHaveBeenCalled();
  });

  it('explains the timing, and keeps Cancelled apart from the routine statuses', async () => {
    renderFields({ focused: { lifecycle: { evidence: 'recorded', value: 'in-progress' } } });
    const user = statusUser();
    await openStatus(user);

    const cancelled = await screen.findByRole('menuitem', { name: 'Cancelled' });
    expect(screen.getByText(STATUS_TIMING_HELP)).toBeInTheDocument();
    expect(cancelled).toHaveClass('text-destructive');
    expect(
      within(cancelled.closest('[role="menu"]') as HTMLElement).getByRole('separator')
    ).toBeInTheDocument();
  });

  it('confirms Complete over unentered scores at Save, and writes only once confirmed', async () => {
    renderFields({
      focused: {
        lifecycle: { evidence: 'recorded', value: 'in-progress' },
        progress: { evidence: 'computed', value: { completed: 6, total: 8 } },
      },
    });
    const user = statusUser();
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Complete' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await save(user);

    const dialog = await screen.findByRole('alertdialog');
    expect(
      within(dialog).getByText('2 paper scores still need entry. Mark this Class complete anyway?')
    ).toBeInTheDocument();
    expect(applyManualClassStatus).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Mark complete' }));
    await waitFor(() =>
      expect(applyManualClassStatus).toHaveBeenCalledWith('class-1', CLASS_STATUS.COMPLETED)
    );
  });

  it('writes nothing when the Complete confirmation is cancelled', async () => {
    renderFields({
      focused: {
        lifecycle: { evidence: 'recorded', value: 'in-progress' },
        progress: { evidence: 'unknown', value: null },
      },
    });
    const user = statusUser();
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Complete' }));
    await save(user);
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/^Entry data is unavailable/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(applyManualClassStatus).not.toHaveBeenCalled();
  });

  it('asks before cancelling, naming the class', async () => {
    renderFields({ focused: { lifecycle: { evidence: 'recorded', value: 'in-progress' } } });
    const user = statusUser();
    await openStatus(user);
    await user.click(await screen.findByRole('menuitem', { name: 'Cancelled' }));
    await save(user);

    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Cancel this class?')).toBeInTheDocument();
    expect(applyManualClassStatus).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel class' }));
    await waitFor(() =>
      expect(applyManualClassStatus).toHaveBeenCalledWith('class-1', CLASS_STATUS.CANCELLED)
    );
  });

  it('edits the expected start in place; going back to the scheduled time is written at Save', async () => {
    renderFields({ source: { revisedExpectedStart: '2026-07-20T15:15:00.000Z' } });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Expected start: .*10:15/ }));
    await user.click(screen.getByRole('button', { name: 'Use scheduled time' }));

    expect(setRevisedExpectedStart).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Use scheduled time' })).toBeNull()
    );
    expect(screen.getByRole('button', { name: /^Expected start: 09:00/ })).toBeInTheDocument();
    await save(user);
    await waitFor(() => expect(setRevisedExpectedStart).toHaveBeenCalledWith('class-1', null));
  });

  it('writes a new expected start only at Save', async () => {
    renderFields();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Expected start: / }));
    const input = screen.getByLabelText('Revised expected start');
    await user.clear(input);
    await user.type(input, '1030');
    await user.click(screen.getByRole('button', { name: 'Use this expected start' }));

    expect(setRevisedExpectedStart).not.toHaveBeenCalled();
    await save(user);
    await waitFor(() =>
      expect(setRevisedExpectedStart).toHaveBeenCalledWith('class-1', '2026-07-20T15:30:00.000Z')
    );
  });

  it('names the visible status first, so screen readers and voice control hear it', () => {
    renderFields();

    expect(
      screen.getByRole('button', { name: 'Status: Not started. Change status of Container Novice' })
    ).toBeInTheDocument();
  });

  it('returns focus to the expected start opener when the editor closes', async () => {
    renderFields();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^Expected start: / }));
    await user.click(screen.getByRole('button', { name: 'Cancel expected start edit' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Expected start: / })).toHaveFocus()
    );
  });
});
