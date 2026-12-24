import { beforeEach, describe, expect, it, vi } from 'vitest';

import { act, render, screen, waitFor } from '@/test/utils/testUtils';
import { ClassFormSlotsContext } from '@/components/panels/edit/classFormSlots';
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
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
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

    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateClass).not.toHaveBeenCalled();
  });

  const otherJudgeClasses = () => [cls({ id: 'class-1' }), cls({ id: 'c4' })];

  it("keeps this class's pick when the judge changes, without the old judge's other classes", async () => {
    setShow(true);
    let latest: ClassShowDayDraftApi | undefined;
    const { user } = renderField(otherJudgeClasses(), draft => (latest = draft));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    await user.click(screen.getByRole('checkbox'));
    await act(async () => latest?.setJudge('judge-2'));

    expectPressed('On paper');
    expect(latest?.draft.classOnPaper).toBe(true);
    expect(latest?.draft.judgeOnPaper).toBeUndefined();
  });

  it.each([
    ['with the box checked', true],
    ['with the box unchecked', false],
  ])('drops the scoring draft when the class finishes %s', async (_how, checkBox) => {
    setShow(true);
    let latest: ClassShowDayDraftApi | undefined;
    const classes = otherJudgeClasses();
    const field = (source: SecretaryCockpitClass) => (
      <ShowDayHarness
        settings={harnessSettings({ source, classes })}
        onDraft={draft => (latest = draft)}
      >
        {draft => (
          <FocusedClassScoringField
            showId="show-1"
            sourceClass={source}
            className="Novice"
            judgeName="Pat Lee"
            draft={draft}
          />
        )}
      </ShowDayHarness>
    );
    const { user, rerender } = render(field(classes[0]!));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    if (checkBox) await user.click(screen.getByRole('checkbox'));
    rerender(field(cls({ id: 'class-1', lifecycle: 'complete' })));

    await waitFor(() => expect(latest?.dirty).toBe(false));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateClass).not.toHaveBeenCalled();
  });

  // Edit class's own Judge field (a started class) is not part of the Show day draft.
  it("offers no box, and drops its choice, once the form's judge differs", async () => {
    setShow(true);
    let latest: ClassShowDayDraftApi | undefined;
    const classes = otherJudgeClasses();
    const field = (judgeId: string) => (
      <ClassFormSlotsContext.Provider value={{ judgeId }}>
        <ShowDayHarness
          settings={harnessSettings({ source: classes[0]!, classes })}
          onDraft={draft => (latest = draft)}
        >
          {draft => (
            <FocusedClassScoringField
              showId="show-1"
              sourceClass={classes[0]!}
              className="Novice"
              judgeName="Pat Lee"
              draft={draft}
            />
          )}
        </ShowDayHarness>
      </ClassFormSlotsContext.Provider>
    );
    const { user, rerender } = render(field('j1'));
    await user.click(screen.getByRole('button', { name: 'On paper' }));
    await user.click(screen.getByRole('checkbox'));
    rerender(field('j2'));

    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await waitFor(() => expect(latest?.draft.judgeOnPaper).toBeUndefined());
    expect(latest?.draft.classOnPaper).toBe(true);
  });

  it("lets the class's own setting win over the opposite show default", () => {
    setShow(false);
    renderField([cls({ id: 'class-1', scoresOnPaper: false })]);
    expectPressed('On a phone');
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
