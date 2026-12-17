import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_STATE,
  readLocalPlacements,
  writeLocalPlacements,
  type LocalPlacementState,
} from './localPlacementStore';
import {
  reconcileLocalPlacements,
  type ReconcileDeps,
  type ServerEntryPlacement,
} from './reconcileLocalPlacements';

const SHOW = 'show-1';

const snapshot = (placementOfB: number) => ({
  classId: 'class-1',
  className: 'Container Novice',
  entries: {
    a: { placement: 1, tie: null, label: 'Armband 1, Rex' },
    b: { placement: placementOfB, tie: null, label: 'Armband 2, Fly' },
  },
});

function deps(patch: Partial<ReconcileDeps> = {}): ReconcileDeps {
  return {
    showId: SHOW,
    currentUserId: async () => 'user-1',
    isOnline: () => true,
    pendingClasses: async () => [],
    pullShow: vi.fn(async () => undefined),
    readServerClass: async (): Promise<ServerEntryPlacement[]> => [
      { id: 'a', placement: 1, tie: null },
      { id: 'b', placement: 2, tie: null },
    ],
    ...patch,
  };
}

const withState = (state: Partial<LocalPlacementState>) =>
  writeLocalPlacements(SHOW, { ...EMPTY_STATE, userId: 'user-1', ...state });

describe('reconcileLocalPlacements (MYK9-3130)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('does nothing when the laptop holds no placements', async () => {
    expect(await reconcileLocalPlacements(deps())).toBe('nothing');
  });

  it('waits while offline or while a score is still being sent', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    expect(await reconcileLocalPlacements(deps({ isOnline: () => false }))).toBe('waiting');
    expect(await reconcileLocalPlacements(deps({ pendingClasses: async ids => ids }))).toBe(
      'waiting'
    );
    expect(readLocalPlacements(SHOW).snapshots['class-1']).toBeDefined();
  });

  it('clears the snapshot without a notice when the server agrees', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    expect(await reconcileLocalPlacements(deps())).toBe('done');
    expect(readLocalPlacements(SHOW)).toEqual(EMPTY_STATE);
  });

  it('keeps a notice naming the class and dogs when the server placed them differently', async () => {
    withState({ snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    const state = readLocalPlacements(SHOW);
    expect(state.snapshots).toEqual({});
    expect(state.notices).toHaveLength(1);
    expect(state.notices[0]?.className).toBe('Container Novice');
    expect(state.notices[0]?.lines).toEqual(['Armband 2, Fly: 3rd here, 2nd on myK9Show']);
  });

  it('keeps the snapshot when the download fails, so the next pass compares again', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    await expect(
      reconcileLocalPlacements(
        deps({
          pullShow: async () => {
            throw new Error('offline again');
          },
        })
      )
    ).rejects.toThrow();
    expect(readLocalPlacements(SHOW).snapshots['class-1']).toBeDefined();
  });

  it('notices a dog the laptop placed that the server did not return, and a dog only the server placed', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    await reconcileLocalPlacements(
      deps({
        readServerClass: async () => [
          { id: 'a', placement: 1, tie: null },
          { id: 'c', placement: 2, tie: null, label: 'Armband 3, Max' },
        ],
      })
    );
    const lines = readLocalPlacements(SHOW).notices[0]?.lines ?? [];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/Armband 2, Fly: 2nd here, not placed on myK9Show/);
    expect(lines[1]).toBe('Armband 3, Max: 2nd on myK9Show, not placed here');
  });

  it('gives each notice its own id', async () => {
    withState({ snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    withState({ ...readLocalPlacements(SHOW), snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    const ids = readLocalPlacements(SHOW).notices.map(n => n.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('does not claim to be done when its cleanup could not be kept,', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    const fail = () => {
      throw new Error('storage blocked');
    };
    const spies = [
      vi.spyOn(localStorage, 'setItem').mockImplementation(fail),
      vi.spyOn(localStorage, 'removeItem').mockImplementation(fail),
    ];
    try {
      expect(await reconcileLocalPlacements(deps())).toBe('waiting');
    } finally {
      spies.forEach(spy => spy.mockRestore());
    }
    expect(readLocalPlacements(SHOW).snapshots['class-1']).toBeDefined();
  });

  it('never compares what another account recorded', async () => {
    const pullShow = vi.fn(async () => undefined);
    withState({ userId: 'someone-else', snapshots: { 'class-1': snapshot(3) } });
    expect(await reconcileLocalPlacements(deps({ pullShow }))).toBe('nothing');
    expect(pullShow).not.toHaveBeenCalled();
    expect(Object.keys(readLocalPlacements(SHOW).snapshots)).toEqual(['class-1']);
  });

  it('compares the classes that are settled and keeps waiting on the one still uploading', async () => {
    withState({
      snapshots: {
        'class-1': snapshot(3),
        'class-2': { ...snapshot(2), classId: 'class-2', className: 'Other class' },
      },
    });
    const outcome = await reconcileLocalPlacements(
      deps({ pendingClasses: async () => ['class-2'] })
    );
    expect(outcome).toBe('partial');
    const state = readLocalPlacements(SHOW);
    expect(Object.keys(state.snapshots)).toEqual(['class-2']);
    expect(state.notices.map(n => n.classId)).toEqual(['class-1']);
  });

  it('tags each notice with the account it is for', async () => {
    withState({ snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    expect(readLocalPlacements(SHOW).notices[0]?.userId).toBe('user-1');
  });
});
