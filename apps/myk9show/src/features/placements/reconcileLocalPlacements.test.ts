import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EMPTY_STATE,
  readLocalPlacements,
  retireFlipOrders,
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
    hasPendingWrites: async () => false,
    sendFlips: vi.fn(async () => undefined),
    pullShow: vi.fn(async () => undefined),
    // While a flip is still queued here, the server still shows the dogs as tied and unflipped.
    readServerClass: async (): Promise<ServerEntryPlacement[]> => {
      const tie = readLocalPlacements(SHOW).flips.length > 0 ? ('unresolved' as const) : null;
      return [
        { id: 'a', placement: 1, tie },
        { id: 'b', placement: 2, tie },
        ...(tie
          ? [
              { id: 'c', placement: 3, tie },
              { id: 'd', placement: 4, tie },
            ]
          : []),
      ];
    },
    readScores: async () => ({ a: 's', b: 's' }),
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
    expect(state.notices[0]?.lines).toEqual(['Armband 2, Fly: 3rd here, 2nd on myK9Show']);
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
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 's' } }],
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
    expect(order).toEqual(['pull', 'send b,a', 'pull']);
    expect(readLocalPlacements(SHOW).flips).toEqual([]);
  });

  it('tells the secretary when the server refuses a flip, and does not retry it', async () => {
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 's' } }],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        sendFlips: async () => {
          throw Object.assign(new Error('refused'), { code: 'MK016' });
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

  it('keeps the flip and waits when sending fails for a reason other than a refusal', async () => {
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 's' } }],
        },
      ],
    });
    const outcome = await reconcileLocalPlacements(
      deps({
        sendFlips: async () => {
          throw new Error('network dropped');
        },
      })
    );
    const state = readLocalPlacements(SHOW);
    expect(outcome).toBe('waiting');
    expect(state.flips).toHaveLength(1);
    expect(state.notices).toEqual([]);
  });

  it('drops a flip whose scores changed, with a notice, instead of sending it', async () => {
    const sendFlips = vi.fn(async () => undefined);
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 'old' } }],
        },
      ],
    });
    await reconcileLocalPlacements(deps({ sendFlips }));
    expect(sendFlips).not.toHaveBeenCalled();
    const state = readLocalPlacements(SHOW);
    expect(state.flips).toEqual([]);
    expect(state.notices[0]?.lines[0]).toMatch(/dropped because a score changed/);
  });

  it('keeps a refusal notice even when the download then fails', async () => {
    let pulls = 0;
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 's' } }],
        },
      ],
    });
    await expect(
      reconcileLocalPlacements(
        deps({
          sendFlips: async () => {
            throw Object.assign(new Error('refused'), { code: 'MK017' });
          },
          pullShow: async () => {
            pulls += 1;
            if (pulls > 1) throw new Error('offline again');
          },
        })
      )
    ).rejects.toThrow();
    expect(readLocalPlacements(SHOW).notices).toHaveLength(1);
  });

  it('notices a dog the laptop placed that the server did not return, and a dog only the server placed', async () => {
    withState({ snapshots: { 'class-1': snapshot(2) } });
    await reconcileLocalPlacements(
      deps({
        readServerClass: async () => [
          { id: 'a', placement: 1, tie: null },
          { id: 'c', placement: 2, tie: null },
        ],
      })
    );
    const lines = readLocalPlacements(SHOW).notices[0]?.lines ?? [];
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/Armband 2, Fly: 2nd here, not placed on myK9Show/);
    expect(lines[1]).toMatch(/2nd on myK9Show was not placed here/);
  });

  it('does not send a flip when myK9Show already decided the tie, and says so', async () => {
    const sendFlips = vi.fn(async () => undefined);
    withState({
      flips: [
        {
          classId: 'class-1',
          className: 'Container Novice',
          trialId: 'trial-1',
          orders: [{ id: 'o1', entryIds: ['a', 'b'], scores: { a: 's', b: 's' } }],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        sendFlips,
        readServerClass: async () => [
          { id: 'a', placement: 2, tie: null },
          { id: 'b', placement: 1, tie: null },
        ],
      })
    );
    expect(sendFlips).not.toHaveBeenCalled();
    expect(readLocalPlacements(SHOW).flips).toHaveLength(0);
    expect(readLocalPlacements(SHOW).notices[0]?.lines[0]).toMatch(
      /already has a different result/
    );
  });

  const resolved = (first: string, second: string): ServerEntryPlacement[] => [
    { id: first, placement: 1, tie: null },
    { id: second, placement: 2, tie: null },
  ];
  const queueCorrection = (baseline: string[] | null) =>
    withState({
      flips: [
        {
          classId: 'class-1',
          className: 'Container Novice',
          trialId: 'trial-1',
          orders: [{ id: 'o1', entryIds: ['a', 'b'], baseline, scores: { a: 's', b: 's' } }],
        },
      ],
    });

  it('sends an offline correction while myK9Show still holds the order it was made from', async () => {
    const sendFlips = vi.fn(async () => undefined);
    queueCorrection(['b', 'a']);
    await reconcileLocalPlacements(
      deps({ sendFlips, readServerClass: async () => resolved('b', 'a') })
    );
    expect(sendFlips).toHaveBeenCalledWith({ classId: 'class-1', orders: [['a', 'b']] });
    expect(readLocalPlacements(SHOW).notices).toHaveLength(0);
  });

  it('settles quietly when myK9Show already holds the queued order', async () => {
    const sendFlips = vi.fn(async () => undefined);
    queueCorrection(['a', 'b']);
    await reconcileLocalPlacements(
      deps({ sendFlips, readServerClass: async () => resolved('a', 'b') })
    );
    expect(sendFlips).not.toHaveBeenCalled();
    expect(readLocalPlacements(SHOW).flips).toHaveLength(0);
    expect(readLocalPlacements(SHOW).notices).toHaveLength(0);
  });

  it('reports a conflict when myK9Show holds a third order', async () => {
    const sendFlips = vi.fn(async () => undefined);
    queueCorrection(['a', 'b']);
    await reconcileLocalPlacements(
      deps({ sendFlips, readServerClass: async () => resolved('b', 'a') })
    );
    expect(sendFlips).not.toHaveBeenCalled();
    expect(readLocalPlacements(SHOW).notices).toHaveLength(1);
  });

  it('gives each notice its own id', async () => {
    withState({ snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    withState({ ...readLocalPlacements(SHOW), snapshots: { 'class-1': snapshot(3) } });
    await reconcileLocalPlacements(deps());
    const ids = readLocalPlacements(SHOW).notices.map(n => n.id);
    expect(new Set(ids).size).toBe(2);
  });

  it('settles each tie order alone: a refused first order does not discard the second', async () => {
    const sent: string[] = [];
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [
            { entryIds: ['b', 'a'], scores: { a: 's', b: 's' } },
            { entryIds: ['d', 'c'], scores: { c: 's', d: 's' } },
          ],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        readScores: async () => ({ a: 's', b: 's', c: 's', d: 's' }),
        sendFlips: async input => {
          const ids = input.orders[0]?.join(',') ?? '';
          sent.push(ids);
          if (ids === 'b,a') throw Object.assign(new Error('refused'), { code: 'MK016' });
        },
      })
    );
    expect(sent).toEqual(['b,a', 'd,c']);
    const state = readLocalPlacements(SHOW);
    expect(state.flips).toEqual([]);
    expect(state.notices).toHaveLength(1);
  });

  it('keeps the second order when the first fails for a network reason', async () => {
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [
            { entryIds: ['b', 'a'], scores: { a: 's', b: 's' } },
            { entryIds: ['d', 'c'], scores: { c: 's', d: 's' } },
          ],
        },
      ],
    });
    const outcome = await reconcileLocalPlacements(
      deps({
        readScores: async () => ({ a: 's', b: 's', c: 's', d: 's' }),
        sendFlips: async () => {
          throw new Error('network dropped');
        },
      })
    );
    expect(outcome).toBe('waiting');
    expect(readLocalPlacements(SHOW).flips[0]?.orders).toHaveLength(2);
  });

  it('never sends or compares what another account recorded', async () => {
    const sendFlips = vi.fn(async () => undefined);
    withState({
      userId: 'someone-else',
      snapshots: { 'class-1': snapshot(3) },
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [{ entryIds: ['b', 'a'], scores: { a: 's', b: 's' } }],
        },
      ],
    });
    expect(await reconcileLocalPlacements(deps({ sendFlips }))).toBe('nothing');
    expect(sendFlips).not.toHaveBeenCalled();
    expect(readLocalPlacements(SHOW).flips).toHaveLength(1);
  });

  it('does not claim to be done when its cleanup could not be kept, and does not wait on its own queue', async () => {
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

  it('skips an order an online save replaced while the pass was running', async () => {
    const sent: string[] = [];
    withState({
      flips: [
        {
          classId: 'class-1',
          trialId: 'trial-1',
          className: 'Container Novice',
          orders: [
            { entryIds: ['b', 'a'], scores: { a: 's', b: 's' } },
            { entryIds: ['d', 'c'], scores: { c: 's', d: 's' } },
          ],
        },
      ],
    });
    await reconcileLocalPlacements(
      deps({
        readScores: async () => ({ a: 's', b: 's', c: 's', d: 's' }),
        pullShow: vi.fn(async () => {
          retireFlipOrders(SHOW, 'class-1', [['a', 'b']]);
        }),
        sendFlips: async input => {
          sent.push(input.orders[0]?.join(',') ?? '');
        },
      })
    );
    expect(sent).toEqual(['d,c']);
  });
});
