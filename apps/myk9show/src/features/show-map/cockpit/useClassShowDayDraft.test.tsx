import { act as reactAct, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CLASS_STATUS } from '@myk9/core';

import { render } from '@/test/utils/testUtils';
import { notifications } from '@/lib/notifications';
import { applyManualClassStatus } from '@/services/show-day/classStatusMutations';
import { setRevisedExpectedStart } from '@/services/show-day/classTimingMutations';

import { ShowDayHarness, assignJudgeAsync, harnessSettings } from './__tests__/showDayHarness';
import type { ClassShowDayDraftApi } from './useClassShowDayDraft';
import type { SecretaryCockpitClass } from './secretaryCockpitTypes';

const { getClassById, updateClass } = vi.hoisted(() => ({
  getClassById: vi.fn(),
  updateClass: vi.fn(),
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassById, updateClass },
}));
vi.mock('@/services/show-day/classStatusMutations', () => ({
  applyManualClassStatus: vi.fn(async () => undefined),
}));
vi.mock('@/services/show-day/classTimingMutations', () => ({
  setRevisedExpectedStart: vi.fn(async () => undefined),
}));
vi.mock('@/hooks/queries/volunteerQueries', () => ({
  useAssignToClass: () => ({ mutateAsync: vi.fn() }),
  useUnassignFromClass: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/lib/notifications', () => ({ notifications: { error: vi.fn() } }));

const cls = (over: Partial<SecretaryCockpitClass>) =>
  ({
    id: 'class-2',
    judgeId: 'judge-2',
    lifecycle: 'not-started',
    scoresOnPaper: null,
    ...over,
  }) as SecretaryCockpitClass;

let latest: ClassShowDayDraftApi;

function renderDraft(classes?: SecretaryCockpitClass[]) {
  const settings = harnessSettings({
    source: { judgeId: 'judge-1', judgeName: 'Jane Judge' },
    ...(classes && { classes }),
  });
  return render(
    <ShowDayHarness settings={settings} onDraft={draft => (latest = draft)}>
      {() => null}
    </ShowDayHarness>
  );
}

const act = async (run: () => void) => {
  reactAct(run);
};

describe('useClassShowDayDraft (MYK9-2805)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getClassById.mockResolvedValue({ id: 'class-1', scoresOnPaper: null });
  });

  it('holds a judge pick as a draft, and writes it at Save through the same assignment', async () => {
    const { user } = renderDraft();
    await act(() => latest.setJudge('judge-2'));

    expect(latest.dirty).toBe(true);
    expect(latest.effectiveJudgeId).toBe('judge-2');
    expect(assignJudgeAsync).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(assignJudgeAsync).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'class-1' }),
        'judge-2'
      )
    );
    await waitFor(() => expect(latest.dirty).toBe(false));
  });

  it('is clean again when the pick goes back to the stored judge', async () => {
    renderDraft();
    await act(() => latest.setJudge('judge-2'));
    await act(() => latest.setJudge(undefined));

    expect(latest.dirty).toBe(false);
  });

  it("points the judge's scoring choice at the classes the new judge will have, after the judge is saved", async () => {
    const { user } = renderDraft([
      { ...harnessSettings().sourceClass, judgeId: 'judge-1' } as SecretaryCockpitClass,
      cls({ id: 'class-2' }),
      cls({ id: 'class-3', lifecycle: 'complete' }),
    ]);
    await act(() => latest.setJudge('judge-2'));
    await act(() => latest.setJudgeOnPaper(true));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(updateClass).toHaveBeenCalledTimes(2));
    expect(updateClass.mock.calls.map(call => call[0]).sort()).toEqual(['class-1', 'class-2']);
    expect(assignJudgeAsync.mock.invocationCallOrder[0]!).toBeLessThan(
      updateClass.mock.invocationCallOrder[0]!
    );
  });

  it("lets the judge's scoring choice cover this class, and a later class pick override it", async () => {
    renderDraft();
    await act(() => latest.setClassOnPaper(false));
    await act(() => latest.setJudgeOnPaper(true));
    // The judge's choice replaced the earlier pick for this class alone.
    expect(latest.draft.classOnPaper).toBeUndefined();

    await act(() => latest.setClassOnPaper(false));
    expect(latest.draft.judgeOnPaper).toBe(true);
    expect(latest.draft.classOnPaper).toBe(false);
  });

  it("keeps both scoring picks when the write fails, and a retry gives the class its own pick over the judge's", async () => {
    const { user } = renderDraft([
      { ...harnessSettings().sourceClass, judgeId: 'judge-1' } as SecretaryCockpitClass,
      cls({ id: 'class-2', judgeId: 'judge-1' }),
    ]);
    await act(() => latest.setJudgeOnPaper(true));
    await act(() => latest.setClassOnPaper(false));
    updateClass.mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(notifications.error).toHaveBeenCalled());
    expect(latest.draft.judgeOnPaper).toBe(true);
    expect(latest.draft.classOnPaper).toBe(false);

    updateClass.mockReset();
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(latest.dirty).toBe(false));
    expect(updateClass).toHaveBeenCalledWith('class-1', { scoresOnPaper: false });
    expect(updateClass).toHaveBeenCalledWith('class-2', { scoresOnPaper: true });
    expect(updateClass).not.toHaveBeenCalledWith('class-1', { scoresOnPaper: true });
  });

  it('names the scoring as not saved when the judge failed and the scoring had to wait', async () => {
    assignJudgeAsync.mockRejectedValueOnce(new Error('offline'));
    const { user } = renderDraft();
    await act(() => latest.setJudge('judge-2'));
    await act(() => latest.setJudgeOnPaper(true));
    await act(() => latest.setClassOnPaper(false));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() =>
      expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('the scoring'))
    );
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('the judge'));
    expect(updateClass).not.toHaveBeenCalled();
    expect(latest.draft.classOnPaper).toBe(false);
    expect(latest.draft.judgeOnPaper).toBe(true);
  });

  it('drops a judge scoring choice made for the judge that was picked before', async () => {
    renderDraft();
    await act(() => latest.setJudgeOnPaper(true));
    await act(() => latest.setJudge('judge-2'));

    expect(latest.draft.judgeOnPaper).toBeUndefined();
  });

  it('keeps the part that failed in the draft, saves the rest and says what was not saved', async () => {
    vi.mocked(applyManualClassStatus).mockRejectedValueOnce(new Error('offline'));
    const { user } = renderDraft();
    await act(() => latest.setStatus(CLASS_STATUS.IN_PROGRESS));
    await act(() => latest.setExpectedStart({ kind: 'set', clockTime: '10:30' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(setRevisedExpectedStart).toHaveBeenCalled());
    await waitFor(() => expect(latest.draft.expectedStart).toBeUndefined());
    expect(latest.draft.status).toBe(CLASS_STATUS.IN_PROGRESS);
    expect(latest.dirty).toBe(true);
    expect(notifications.error).toHaveBeenCalledWith(expect.stringContaining('the status'));
  });
});
