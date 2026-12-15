import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitDrawEntryIfRequired, type DrawSubmitContext } from './submitDrawEntry';

const fetchShowEntryMethod = vi.fn();
const submitEntryDrawRequests = vi.fn();
const replicatedShowPhase = vi.fn();
vi.mock('@/features/registration/useShowEntryMethod', () => ({
  fetchShowEntryMethod: (...args: unknown[]) => fetchShowEntryMethod(...args),
  replicatedShowPhase: (...args: unknown[]) => replicatedShowPhase(...args),
}));
vi.mock('@/features/registration/submitEntryDrawRequests', () => ({
  DISMISS_ACTION: {},
  DRAW_ENTERED_MESSAGE: 'entered',
  submitEntryDrawRequests: (...args: unknown[]) => submitEntryDrawRequests(...args),
}));
vi.mock('@/lib/notifications', () => ({ notifications: { success: vi.fn() } }));

const selections = [{ dogId: 'd1', selectedClasses: [{ classId: 'c1' }, { classId: 'c2' }] }];

function ctx(mode: 'exhibitor' | 'organizer' = 'exhibitor'): DrawSubmitContext {
  return {
    showId: 's1',
    currentWorkflowMode: mode,
    exhibitorProfileId: 'x1',
    handlerAssignments: {},
    invalidateOwnTodayEntries: vi.fn(),
    discardDraftsWithoutFinalSave: vi.fn(),
    navigate: vi.fn(),
  } as unknown as DrawSubmitContext;
}

describe('submitDrawEntryIfRequired', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('leaves a first-received show to the ordinary path', async () => {
    fetchShowEntryMethod.mockResolvedValue('first_received');
    await expect(submitDrawEntryIfRequired(ctx(), selections as never)).resolves.toBe(false);
    expect(submitEntryDrawRequests).not.toHaveBeenCalled();
  });

  it('stops an Enter the draw press when the show is no longer a draw', async () => {
    fetchShowEntryMethod.mockResolvedValue('first_received');
    await expect(
      submitDrawEntryIfRequired({ ...ctx(), drawEntry: true }, selections as never)
    ).rejects.toThrow(/no longer takes entries by draw/);
  });

  it('stops an exhibitor whose method cannot be read', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    await expect(submitDrawEntryIfRequired(ctx(), selections as never)).rejects.toThrow(
      /could not check how this show takes entries/
    );
  });

  it('refuses the offline desk on a show its replicated row says is before its draw', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    replicatedShowPhase.mockResolvedValue('random_draw');
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).rejects.toThrow(
      /random draw/
    );
  });

  it('lets the offline desk carry on for a show this device holds no copy of', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    replicatedShowPhase.mockResolvedValue(null);
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).resolves.toBe(
      false
    );
  });

  it('lets the offline desk key a draw show once its draw has run', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    replicatedShowPhase.mockResolvedValue('first_received');
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).resolves.toBe(
      false
    );
    expect(replicatedShowPhase).toHaveBeenCalledWith('s1');
  });

  it('refuses to key a draw show directly for staff', async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).rejects.toThrow(
      /random draw/
    );
  });

  it('files requests, clears the draft, then leaves', async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    submitEntryDrawRequests.mockImplementation(async ({ onFiled }) => {
      onFiled('d1', 'c1');
      onFiled('d1', 'c2');
    });
    const c = ctx();
    await expect(submitDrawEntryIfRequired(c, selections as never)).resolves.toBe(true);
    expect(c.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([
      { dogId: 'd1', classId: 'c1' },
      { dogId: 'd1', classId: 'c2' },
    ]);
    expect(c.navigate).toHaveBeenCalledWith('/exhibitor/entries');
  });

  it('keeps already-filed pairs out of the draft when a later one is refused', async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    submitEntryDrawRequests.mockImplementation(async ({ onFiled }) => {
      onFiled('d1', 'c1');
      throw new Error('refused');
    });
    const c = ctx();
    await expect(submitDrawEntryIfRequired(c, selections as never)).rejects.toThrow(
      /1 of your requests were filed/
    );
    expect(c.discardDraftsWithoutFinalSave).toHaveBeenCalledWith([{ dogId: 'd1', classId: 'c1' }]);
    expect(c.navigate).not.toHaveBeenCalled();
  });
});
