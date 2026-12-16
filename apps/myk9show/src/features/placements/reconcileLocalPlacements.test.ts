import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_STATE,
  readLocalPlacements,
  writeLocalPlacements,
  type LocalPlacementState,
} from './localPlacementStore';
import { reconcileLocalPlacements, type ReconcileDeps } from './reconcileLocalPlacements';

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
    isOnline: () => true,
    hasPendingWrites: async () => false,
    sendFlips: vi.fn(async () => undefined),
    pullShow: vi.fn(async () => undefined),
    readServerClass: async () => [
      { id: 'a', placement: 1, tie: null },
      { id: 'b', placement: 2, tie: null },
    ],
    ...patch,
  };
}

const withState = (state: Partial<LocalPlacementState>) =>
  writeLocalPlacements(SHOW, { ...EMPTY_STATE, ...state });

describe('reconcileLocalPlacements (MYK9-3130)', () => {
  beforeEach(() => localStorage.clear());

  it('does nothing when the laptop holds no placements', async () => {
    expect(await reconcileLocalPlacements(deps())).toBe('nothing');
  });

  it('waits while offline or while a score is still being sent', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    expect(await reconcileLocalPlacements(deps({ isOnline: () => false }))).toBe('waiting');
    expect(await reconcileLocalPlacements(deps({ hasPendingWrites: async () => true }))).toBe(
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
    expect(state.notices[0]?.lines).toEqual(['Armband 2, Fly: 3rd here, 2nd on the server']);
  });

  it('sends each flip once, before reading the server placements', async () => {
    const order: string[] = [];
    withState({
      snapshots: { 'class-1': snapshot(2) },
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: {} }],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        sendFlips: async input => {
          order.push(`send ${input.orders[0]?.join(',')}`);
        },
        pullShow: async () => {
          order.push('pull');
        },
      })
    );
    expect(order).toEqual(['send b,a', 'pull']);
    expect(readLocalPlacements(SHOW).flips).toEqual([]);
  });

  it('tells the secretary when the server refuses a flip, and does not retry it', async () => {
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: {} }],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        sendFlips: async () => {
          throw new Error('MK016');
        },
      })
    );
    const state = readLocalPlacements(SHOW);
    expect(state.flips).toEqual([]);
    expect(state.notices[0]?.lines[0]).toMatch(/Record it again/);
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
});
