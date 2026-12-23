import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitDrawEntryIfRequired, type DrawSubmitContext } from './submitDrawEntry';

const fetchShowEntryMethod = vi.fn();
const submitEntryDrawRequests = vi.fn();
const confirmedShowPhase = vi.fn();
vi.mock('@/features/registration/useShowEntryMethod', () => ({
  fetchShowEntryMethod: (...args: unknown[]) => fetchShowEntryMethod(...args),
  confirmedShowPhase: (...args: unknown[]) => confirmedShowPhase(...args),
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
    showDeskDrawReceipt: vi.fn(),
    releaseLeaveGuard: vi.fn(),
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

  it('refuses the offline desk on a show the server last confirmed as a draw show', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue({
      phase: 'random_draw',
      confirmedAt: '2026-12-15T10:00:00Z',
    });
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).rejects.toThrow(
      /random draw/
    );
  });

  it('refuses the offline desk when this device never got a confirmed answer', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue(null);
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).rejects.toThrow(
      /not confirmed how this show takes entries/
    );
  });

  it('lets the offline desk carry on when the server last confirmed first-received', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue({
      phase: 'first_received',
      confirmedAt: '2026-12-15T10:00:00Z',
    });
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).resolves.toBe(
      false
    );
  });

  it('refuses the offline desk while the draw it last saw can still be undone', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue({
      phase: 'first_received',
      confirmedAt: new Date().toISOString(),
      reversibleUntil: new Date(Date.now() + 60_000).toISOString(),
    });
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).rejects.toThrow(
      /can still be undone/
    );
  });

  it('lets the offline desk carry on once the undo window has passed', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue({
      phase: 'first_received',
      confirmedAt: '2026-12-15T10:00:00Z',
      reversibleUntil: new Date(Date.now() - 60_000).toISOString(),
    });
    await expect(submitDrawEntryIfRequired(ctx('organizer'), selections as never)).resolves.toBe(
      false
    );
  });

  it('refuses an offline desk submit from a draw screen even if the last answer says first-received', async () => {
    fetchShowEntryMethod.mockRejectedValue(new Error('offline'));
    confirmedShowPhase.mockReturnValue({
      phase: 'first_received',
      confirmedAt: '2026-12-15T10:00:00Z',
    });
    const c = { ...ctx('organizer'), drawEntry: true };
    await expect(submitDrawEntryIfRequired(c, selections as never)).rejects.toThrow(/random draw/);
  });

  it('refuses a desk draw screen once the show no longer takes entries by draw', async () => {
    fetchShowEntryMethod.mockResolvedValue('first_received');
    const c = { ...ctx('organizer'), drawEntry: true };
    await expect(submitDrawEntryIfRequired(c, selections as never)).rejects.toThrow(
      /no longer takes entries by draw/
    );
    expect(submitEntryDrawRequests).not.toHaveBeenCalled();
  });

  it('files a desk entry on a draw show as mailed requests with no exhibitor (MYK9-3072)', async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    submitEntryDrawRequests.mockImplementation(async ({ onFiled }) => {
      onFiled('d1', 'c1');
    });
    const c = ctx('organizer');
    await expect(submitDrawEntryIfRequired(c, selections as never)).resolves.toBe(true);
    expect(submitEntryDrawRequests).toHaveBeenCalledWith(
      expect.objectContaining({ exhibitorProfileId: null, joinedVia: 'mail_in' })
    );
    // MYK9-3407/3408: the desk ends on the receipt step, never a navigation the leave guard sees.
    expect(c.showDeskDrawReceipt).toHaveBeenCalledWith([{ dogId: 'd1', classId: 'c1' }]);
    expect(c.navigate).not.toHaveBeenCalled();
  });

  it("never files the organizer's own profile for a desk entry", async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    submitEntryDrawRequests.mockResolvedValue(undefined);
    await submitDrawEntryIfRequired(ctx('organizer'), selections as never);
    expect(submitEntryDrawRequests.mock.calls[0]?.[0]).not.toHaveProperty(
      'exhibitorProfileId',
      'x1'
    );
  });

  it("files an exhibitor's own entry online under her profile", async () => {
    fetchShowEntryMethod.mockResolvedValue('random_draw');
    submitEntryDrawRequests.mockResolvedValue(undefined);
    await submitDrawEntryIfRequired(ctx(), selections as never);
    const args = submitEntryDrawRequests.mock.calls[0]?.[0];
    expect(args).toMatchObject({ exhibitorProfileId: 'x1' });
    expect(args).not.toHaveProperty('joinedVia');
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
    // MYK9-3407: released first, or a dog she created here reads as having no entry.
    expect(vi.mocked(c.releaseLeaveGuard).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(c.navigate).mock.invocationCallOrder[0]!
    );
    expect(c.showDeskDrawReceipt).not.toHaveBeenCalled();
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
