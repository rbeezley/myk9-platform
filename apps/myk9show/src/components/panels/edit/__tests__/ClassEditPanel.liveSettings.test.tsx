/**
 * MYK9-2379: Edit class opened from Show Desk holds the class settings (status, judge, scoring,
 * expected start, stewards). The panel's own Status gives way to them, and Save Changes never
 * writes status or judge back from the form's older copy. MYK9-2805: those settings are a draft
 * (`showDay`) that Save Changes writes and Cancel asks about, like every other field.
 */
import { describe, it, expect, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClassEditPanel } from '../ClassEditPanel';
import { withoutLiveSettings } from '../ClassEditPanel.helpers';
import { useClassFormSlots } from '../classFormSlots';
import type { ShowDayDraftHandle } from '../ClassEditPanel.types';
import type { ClassData } from '@/components/classes/types/classTypes';
import { ClassLiveSettingsCard } from '../ClassLiveSettingsCard';

vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: [] }) }));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ people: [] }) }));
vi.mock('@/hooks/useClassRequirements', () => ({
  useClassRequirements: () => ({ autoFill: undefined }),
}));

const fullClass = (extra: Partial<ClassData> = {}) =>
  ({
    id: 'cls-1',
    element: 'Exterior',
    level: 'Excellent',
    section: 'A',
    judgeId: 'judge-1',
    judge: 'Jane Judge',
    status: 'Scheduled',
    classOrder: '1',
    estimatedJudgingTime: '5:00',
    ...extra,
  }) as Partial<ClassData>;

// Show Desk's class carries a judge and no estimatedJudgingTime, so the panel renders its simple
// form: the shape Edit class really opens with.
const simpleClass = () => ({
  id: 'cls-1',
  element: 'Exterior',
  level: 'Excellent',
  section: '',
  judgeId: 'judge-1',
  judgeName: 'Jane Judge',
  status: 'Upcoming',
  entries: 4,
});

function renderPanel(
  liveSettings?: React.ReactNode,
  initial: Partial<ClassData> = fullClass(),
  liveJudge = false,
  showDay?: ShowDayDraftHandle
) {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const view = render(
    <ClassEditPanel
      open
      onClose={vi.fn()}
      classId="cls-1"
      className="Exterior Excellent"
      initialClassData={initial}
      onSave={onSave}
      liveSettings={liveSettings}
      showDay={showDay}
      liveJudge={liveJudge}
    />
  );
  return { ...view, onSave };
}

describe('ClassEditPanel with Show Desk class settings', () => {
  it('shows the settings first on the Basic tab, in place of its own Status field', async () => {
    renderPanel(<span>Settings from Show Desk</span>);

    const card = await screen.findByTestId('class-live-settings');
    expect(within(card).getByText('Settings from Show Desk')).toBeInTheDocument();
    expect(screen.queryByLabelText('Status')).not.toBeInTheDocument();
  });

  it('keeps its own Status field when opened without them (Class Details, Setup)', async () => {
    renderPanel();

    expect(await screen.findByText('Basic Information')).toBeInTheDocument();
    expect(screen.queryByTestId('class-live-settings')).not.toBeInTheDocument();
    expect(screen.getByText('Status')).toBeInTheDocument();
  });

  it('saves only what this form changed: not the status or judge it opened with', async () => {
    const { user, onSave } = renderPanel(<span>Settings</span>);
    await user.click(await screen.findByRole('tab', { name: /Timing/ }));
    const limit = screen.getByLabelText('Estimated Judging Time');
    await user.clear(limit);
    await user.type(limit, '430');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const patch = onSave.mock.calls[0]![0] as Record<string, unknown>;
    expect(patch).toEqual(expect.objectContaining({ estimatedJudgingTime: '4:30' }));
    for (const key of ['status', 'judge', 'judgeId', 'judgeName']) {
      expect(patch).not.toHaveProperty(key);
    }
  });

  it('still writes status and judge when opened without the settings', async () => {
    const { user, onSave } = renderPanel();
    await user.click(await screen.findByRole('tab', { name: /Timing/ }));
    const limit = screen.getByLabelText('Estimated Judging Time');
    await user.clear(limit);
    await user.type(limit, '430');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'Scheduled', judgeId: 'judge-1' })
    );
  });
});

/** Stands in for the Show day card, which places the Judge field the form hands it (MYK9-2856). */
function SettingsWithSlots() {
  const { judge } = useClassFormSlots();
  return (
    <ClassLiveSettingsCard>
      <span>Settings from Show Desk</span>
      {judge}
    </ClassLiveSettingsCard>
  );
}

describe('ClassEditPanel with Show Desk class settings, simple form', () => {
  const simple = (extra: Record<string, unknown> = {}) =>
    ({ ...simpleClass(), ...extra }) as unknown as Partial<ClassData>;

  it('says "Show day", and no longer that changes save right away (MYK9-2805)', async () => {
    renderPanel(<SettingsWithSlots />, simple(), true);

    const card = await screen.findByTestId('class-live-settings');
    expect(within(card).getByText('Show day')).toBeInTheDocument();
    expect(screen.queryByText(/save right away/i)).not.toBeInTheDocument();
    expect(within(card).getByText('Settings from Show Desk')).toBeInTheDocument();
    expect(screen.queryByText('Status')).not.toBeInTheDocument();
  });

  it('shows one Judge: the form field is hidden while the live control holds it', async () => {
    renderPanel(<SettingsWithSlots />, simple(), true);

    await screen.findByTestId('class-live-settings');
    expect(screen.queryByText('Judge')).not.toBeInTheDocument();
  });

  it('shows the form Judge field when the live control is not offered (a started class)', async () => {
    renderPanel(<SettingsWithSlots />, simple(), false);

    await screen.findByTestId('class-live-settings');
    expect(screen.getByText('Judge')).toBeInTheDocument();
  });

  it('keeps its own Status and Judge when opened without the settings', async () => {
    renderPanel(undefined, simple());

    expect(await screen.findByText('Status')).toBeInTheDocument();
    expect(screen.getByText('Judge')).toBeInTheDocument();
    expect(screen.queryByTestId('class-live-settings')).not.toBeInTheDocument();
  });
});

describe('ClassEditPanel with a Show day draft (MYK9-2805)', () => {
  const simple = () =>
    ({ ...simpleClass(), allowsWaitlist: false }) as unknown as Partial<ClassData>;

  it('keeps Save Changes off until the draft changes', async () => {
    renderPanel(<span>Settings</span>, simple(), true, {
      dirty: false,
      confirm: vi.fn(),
      save: vi.fn(),
    });

    expect(await screen.findByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('enables Save Changes for a draft alone, and Save writes the draft and no class patch', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { user, onSave } = renderPanel(<span>Settings</span>, simple(), true, {
      dirty: true,
      confirm: vi.fn().mockResolvedValue(undefined),
      save,
    });

    const button = await screen.findByRole('button', { name: 'Save changes' });
    expect(button).toBeEnabled();
    await user.click(button);

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('writes the class details too when the form changed beside the draft', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { user, onSave } = renderPanel(<span>Settings</span>, simple(), true, {
      dirty: true,
      confirm: vi.fn().mockResolvedValue(undefined),
      save,
    });
    await user.click(await screen.findByRole('switch', { name: 'Allow waitlist' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ allowsWaitlist: true }));
  });

  it('asks what needs confirming before writing the class details, and writes nothing on a "no"', async () => {
    const { PanelSaveHandledError } = await import('../panelSaveErrors');
    const save = vi.fn();
    const confirm = vi.fn().mockRejectedValue(new PanelSaveHandledError());
    const { user, onSave } = renderPanel(<span>Settings</span>, simple(), true, {
      dirty: true,
      confirm,
      save,
    });
    await user.click(await screen.findByRole('switch', { name: 'Allow waitlist' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => expect(confirm).toHaveBeenCalled());
    expect(onSave).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('asks "Discard changes?" on Cancel with only the draft changed', async () => {
    const onClose = vi.fn();
    const save = vi.fn();
    const { user } = render(
      <ClassEditPanel
        open
        onClose={onClose}
        classId="cls-1"
        className="Exterior Excellent"
        initialClassData={simple()}
        onSave={vi.fn()}
        liveSettings={<span>Settings</span>}
        showDay={{ dirty: true, confirm: vi.fn(), save }}
        liveJudge
      />
    );

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(await screen.findByText('Discard changes?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('closes without asking when nothing is drafted', async () => {
    const onClose = vi.fn();
    const { user } = render(
      <ClassEditPanel
        open
        onClose={onClose}
        classId="cls-1"
        className="Exterior Excellent"
        initialClassData={simple()}
        onSave={vi.fn()}
        liveSettings={<span>Settings</span>}
        showDay={{ dirty: false, confirm: vi.fn(), save: vi.fn() }}
        liveJudge
      />
    );

    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByText('Discard changes?')).not.toBeInTheDocument();
  });
});

describe('withoutLiveSettings', () => {
  const patch = { status: 'Scheduled', judge: 'Jane', judgeId: 'j1', judgeName: 'Jane', x: 1 };

  it('drops status and the judge, which the Show day draft writes', () => {
    expect(withoutLiveSettings(patch, { keepJudge: false })).toEqual({ x: 1 });
  });

  it('keeps a judge picked in the form, but never the status', () => {
    expect(withoutLiveSettings(patch, { keepJudge: true })).toEqual({
      judge: 'Jane',
      judgeId: 'j1',
      judgeName: 'Jane',
      x: 1,
    });
  });
});

describe('ClassEditPanel when the live judge changes while it is open', () => {
  const simple = (judgeId: string, judgeName: string) =>
    ({
      ...simpleClass(),
      judgeId,
      judgeName,
      allowsWaitlist: false,
    }) as unknown as Partial<ClassData>;
  const panel = (
    judge: { id: string; name: string },
    onSave = vi.fn().mockResolvedValue(undefined)
  ) => (
    <ClassEditPanel
      open
      onClose={vi.fn()}
      classId="cls-1"
      className="Exterior Excellent"
      initialClassData={simple('judge-1', 'Jane Judge')}
      onSave={onSave}
      liveSettings={<SettingsWithSlots />}
      liveJudge={false}
      currentJudge={{ id: judge.id, name: judge.name, status: 'in_progress' }}
    />
  );

  it('moves the form Judge to the live one, and saves nothing about the judge', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const { user, rerender } = render(panel({ id: 'judge-1', name: 'Jane Judge' }, onSave));
    expect(await screen.findByText('Jane Judge')).toBeInTheDocument();

    // An unsaved edit in the form: the baseline reset alone would not re-seed it.
    await user.click(screen.getByRole('switch', { name: 'Allow waitlist' }));

    rerender(panel({ id: 'judge-2', name: 'Bob Barker' }, onSave));
    expect(await screen.findByText('Bob Barker')).toBeInTheDocument();
    expect(screen.queryByText('Jane Judge')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    const patch = onSave.mock.calls[0]![0] as Record<string, unknown>;
    expect(patch).toEqual(expect.objectContaining({ allowsWaitlist: true }));
    expect(patch).not.toHaveProperty('judgeId');
  });
});
