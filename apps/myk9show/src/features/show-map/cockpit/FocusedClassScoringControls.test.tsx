import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowDayHarness, harnessSettings } from './__tests__/showDayHarness';
import type { ClassShowDayDraftApi } from './useClassShowDayDraft';
import { useShowStore } from '@/store/showStore';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const { getClassById, updateClass } = vi.hoisted(() => ({
  getClassById: vi.fn(),
  updateClass: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassById, updateClass },
}));

import { FocusedClassScoringField } from './FocusedClassScoringControls';

const cls = (over: Partial<SecretaryCockpitClass>): SecretaryCockpitClass =>
  ({
    id: 'c1',
    judgeId: 'j1',
    judgeName: 'Pat Lee',
    lifecycle: 'not-started',
    scoresOnPaper: null,
    ...over,
  }) as SecretaryCockpitClass;

function setShow(usesDeviceScoring: boolean) {
  useShowStore.setState({
    shows: [{ id: 'show-1', usesDeviceScoring }] as never,
  });
}

function renderControls(
  classes: SecretaryCockpitClass[],
  show: (draft: Parameters<typeof FocusedClassScoringField>[0]['draft']) => React.ReactNode,
  onDraft?: (draft: ClassShowDayDraftApi) => void
) {
  const settings = harnessSettings({ source: classes[0]!, classes });
  return render(
    <ShowDayHarness settings={settings} {...(onDraft && { onDraft })}>
      {show}
    </ShowDayHarness>
  );
}

describe('FocusedClassScoringControls (MYK9-1971, drafts MYK9-2805)', () => {
  beforeEach(() => {
    getClassById.mockReset();
    updateClass.mockReset();
    getClassById.mockResolvedValue({ id: 'c1', scoresOnPaper: null });
  });

  it('reads the show switch from the live replica, so a paper show shows paper', () => {
    setShow(false);
    renderControls([cls({ id: 'class-1' })], draft => (
      <FocusedClassScoringField
        showId="show-1"
        sourceClass={cls({ id: 'class-1' })}
        className="Novice"
        judgeName="Pat Lee"
        draft={draft}
      />
    ));
    expect(screen.getByRole('button', { name: 'On paper' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('shows plain words, no buttons, once the class is complete', () => {
    setShow(true);
    const done = cls({ id: 'class-1', lifecycle: 'complete', scoresOnPaper: true });
    renderControls([done], draft => (
      <FocusedClassScoringField
        showId="show-1"
        sourceClass={done}
        className="Novice"
        judgeName="Pat Lee"
        draft={draft}
      />
    ));
    expect(screen.getByText('Scored on paper')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'On paper' })).not.toBeInTheDocument();
  });

  it('writes the class scoring only when Save Changes is pressed', async () => {
    setShow(true);
    const one = cls({ id: 'class-1' });
    const { user } = renderControls([one], draft => (
      <FocusedClassScoringField
        showId="show-1"
        sourceClass={one}
        className="Novice"
        judgeName="Pat Lee"
        draft={draft}
      />
    ));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expect(updateClass).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(updateClass).toHaveBeenCalledWith('class-1', { scoresOnPaper: true })
    );
  });

  const renderField = (
    classes: SecretaryCockpitClass[],
    onDraft?: (draft: ClassShowDayDraftApi) => void
  ) =>
    renderControls(
      classes,
      draft => (
        <FocusedClassScoringField
          showId="show-1"
          sourceClass={classes[0]!}
          className="Novice"
          judgeName="Pat Lee"
          draft={draft}
        />
      ),
      onDraft
    );
  const judgeClasses = () => [
    cls({ id: 'class-1' }),
    cls({ id: 'c2', lifecycle: 'complete' }),
    cls({ id: 'c3', judgeId: 'j2' }),
    cls({ id: 'c4', lifecycle: 'in-progress' }),
  ];
  const savedWrites = () =>
    updateClass.mock.calls.map(call => [call[0], call[1].scoresOnPaper]).sort();

  const expectPressed = (name: 'On paper' | 'On a phone') => {
    const other = name === 'On paper' ? 'On a phone' : 'On paper';
    expect(screen.getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: other })).toHaveAttribute('aria-pressed', 'false');
  };
  const expectDraftOnly = () => {
    expect(updateClass).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  };

  // The buttons are the only feedback for an unsaved choice.
  it('presses the drafted choice in one tap, for this class and with the box checked', async () => {
    setShow(true);
    const { user } = renderField(judgeClasses());
    expectPressed('On a phone');

    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expectPressed('On paper');
    await user.click(screen.getByRole('button', { name: 'On a phone' }));
    expectPressed('On a phone');

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expectPressed('On paper');
    await user.click(screen.getByRole('button', { name: 'On a phone' }));
    expectPressed('On a phone');
    expectDraftOnly();
  });

  it("writes the judge's still-open classes, the way the buttons show, when the box is checked", async () => {
    setShow(true);
    const { user } = renderField(judgeClasses());
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    await user.click(screen.getByRole('checkbox'));
    expect(updateClass).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(updateClass).toHaveBeenCalledTimes(2));
    expect(savedWrites()).toEqual([
      ['c4', true],
      ['class-1', true],
    ]);
  });

  it('a tap on the buttons while the box is checked moves every class together', async () => {
    setShow(true);
    const { user } = renderField(judgeClasses());
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(updateClass).toHaveBeenCalledTimes(2));
    expect(savedWrites()).toEqual([
      ['c4', true],
      ['class-1', true],
    ]);
  });

  it('unchecking keeps the pick for this class alone', async () => {
    setShow(true);
    const { user } = renderField(judgeClasses());
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(updateClass).toHaveBeenCalledWith('class-1', { scoresOnPaper: true })
    );
    expect(updateClass).toHaveBeenCalledTimes(1);
  });

  // A leftover draft would keep Save enabled and ask "Discard changes?" for nothing.
  it('clears the draft, and writes nothing, for a pick put back to what is stored', async () => {
    setShow(true);
    let latest: ClassShowDayDraftApi | undefined;
    const { user } = renderField(judgeClasses(), draft => (latest = draft));

    await user.click(screen.getByRole('button', { name: 'On paper' }));
    expect(latest?.dirty).toBe(true);
    await user.click(screen.getByRole('button', { name: 'On a phone' }));
    expect(latest?.draft.classOnPaper).toBeUndefined();
    expect(latest?.dirty).toBe(false);

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('checkbox'));
    expect(latest?.draft.judgeOnPaper).toBeUndefined();
    expect(latest?.dirty).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(updateClass).not.toHaveBeenCalled();
  });

  it.each([
    ['the class has no judge', [cls({ id: 'class-1', judgeId: null })]],
    ['the judge has no other class to run', [cls({ id: 'class-1' })]],
  ])('offers no box when %s', (_why, classes) => {
    setShow(true);
    renderField(classes);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
