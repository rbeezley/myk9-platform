import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render, screen, waitFor } from '@/test/utils/testUtils';
import { ShowDayHarness, harnessSettings } from './__tests__/showDayHarness';
import { useShowStore } from '@/store/showStore';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const { getClassById, updateClass } = vi.hoisted(() => ({
  getClassById: vi.fn(),
  updateClass: vi.fn(),
}));

vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassById, updateClass },
}));

import { FocusedClassJudgeScoring, FocusedClassScoringField } from './FocusedClassScoringControls';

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
  show: (draft: Parameters<typeof FocusedClassScoringField>[0]['draft']) => React.ReactNode
) {
  const settings = harnessSettings({ source: classes[0]!, classes });
  return render(<ShowDayHarness settings={settings}>{show}</ShowDayHarness>);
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
        draft={draft}
      />
    ));
    expect(
      screen.getByRole('button', { name: "Scores on paper (the show's usual way)" })
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows plain words, no buttons, once the class is complete', () => {
    setShow(true);
    const done = cls({ id: 'class-1', lifecycle: 'complete', scoresOnPaper: true });
    renderControls([done], draft => (
      <FocusedClassScoringField
        showId="show-1"
        sourceClass={done}
        className="Novice"
        draft={draft}
      />
    ));
    expect(screen.getByText('Scores on paper')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Scores on paper' })).not.toBeInTheDocument();
  });

  it('writes the class scoring only when Save Changes is pressed', async () => {
    setShow(true);
    const one = cls({ id: 'class-1' });
    const { user } = renderControls([one], draft => (
      <FocusedClassScoringField
        showId="show-1"
        sourceClass={one}
        className="Novice"
        draft={draft}
      />
    ));
    await user.click(screen.getByRole('button', { name: 'Scores on paper' }));
    expect(updateClass).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() =>
      expect(updateClass).toHaveBeenCalledWith('class-1', { scoresOnPaper: true })
    );
  });

  it("writes only the judge's classes that are still open, at Save", async () => {
    setShow(true);
    const classes = [
      cls({ id: 'class-1' }),
      cls({ id: 'c2', lifecycle: 'complete' }),
      cls({ id: 'c3', judgeId: 'j2' }),
      cls({ id: 'c4', lifecycle: 'in-progress' }),
    ];
    const { user } = renderControls(classes, draft => (
      <FocusedClassJudgeScoring showId="show-1" judgeName="Pat Lee" draft={draft} />
    ));
    await user.click(screen.getByRole('button', { name: 'Scores on paper' }));
    expect(updateClass).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(updateClass).toHaveBeenCalledTimes(2));
    expect(updateClass.mock.calls.map(call => call[0]).sort()).toEqual(['c4', 'class-1']);
  });

  it('offers nothing for a class with no judge', () => {
    setShow(true);
    renderControls([cls({ id: 'class-1', judgeId: null })], draft => (
      <div data-testid="slot">
        <FocusedClassJudgeScoring showId="show-1" judgeName={null} draft={draft} />
      </div>
    ));
    expect(screen.getByTestId('slot')).toBeEmptyDOMElement();
  });
});
