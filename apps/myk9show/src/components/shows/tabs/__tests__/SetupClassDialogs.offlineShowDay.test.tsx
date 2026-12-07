import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { SetupClassDialogs } from '../SetupClassDialogs';

// MYK9-2857: offline, a Save that changed only the Show day draft (Expected start, status,
// scoring) must write that draft through the replicated path and must not attempt the online-only
// class write. The real ClassEditPanel is mounted: the bug lived in how it decided the form had
// changed.

const updateClass = vi.hoisted(() => vi.fn());
const onClose = vi.fn();

vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => 'Needs a connection' }));
vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({ classes: [], updateClass, deleteClass: vi.fn() }),
}));
vi.mock('@/services/database/judges', () => ({ upsertClassJudgeAssignment: vi.fn() }));
vi.mock('@/store/showStore', () => ({ useShowStore: () => ({ shows: [] }) }));
vi.mock('@/store/userStore', () => ({ useUserStore: () => ({ people: [] }) }));
vi.mock('@/hooks/useClassRequirements', () => ({
  useClassRequirements: () => ({ autoFill: undefined }),
}));

const base = {
  id: 'c1',
  trialId: 't1',
  element: 'Containers',
  level: 'Novice',
  section: 'A',
  judgeId: 'j1',
  judge: 'Jane Judge',
  status: 'Scheduled',
  allowsWaitlist: false,
  entryFee: 20,
};

describe.each([
  ['simple form', base],
  ['full form', { ...base, estimatedJudgingTime: '5:00', maxEntries: 10 }],
])('SetupClassDialogs offline, only the Show day draft changed (%s)', (_name, classSnapshot) => {
  it('saves the draft and never touches the online-only class write', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const { user } = render(
      <SetupClassDialogs
        showId="s1"
        pending={{ trialId: 't1', requestId: 1, classSnapshot: classSnapshot as never }}
        onClose={onClose}
        liveSettings={<span>Settings</span>}
        liveJudge
        showDay={{ dirty: true, confirm: vi.fn().mockResolvedValue(undefined), save }}
      />
    );

    await user.click(await screen.findByRole('button', { name: 'Save Changes' }));

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(updateClass).not.toHaveBeenCalled();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });
});
