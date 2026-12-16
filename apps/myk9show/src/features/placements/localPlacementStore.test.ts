import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addPendingFlip,
  classHasPendingPlacementWork,
  dismissPlacementNotice,
  readLocalPlacements,
  isFlipOrderQueued,
  retireFlipOrders,
  writeLocalPlacements,
  EMPTY_STATE,
} from './localPlacementStore';

const flip = (entryIds: string[]) => ({
  classId: 'class-1',
  trialId: 'trial-1',
  className: 'Container Novice',
  orders: [{ entryIds, scores: Object.fromEntries(entryIds.map(id => [id, 's'])) }],
});

describe('localPlacementStore (MYK9-3130)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('saves a flip for the signed-in account and refuses another account', () => {
    expect(addPendingFlip('show-1', flip(['b', 'a']), 'user-1')).toBe('saved');
    expect(addPendingFlip('show-1', flip(['d', 'c']), 'user-2')).toBe('not-yours');
    expect(readLocalPlacements('show-1').flips[0]?.orders).toHaveLength(1);
  });

  it('fails closed, with its own answer, when the signed-in account is unknown', () => {
    expect(addPendingFlip('show-1', flip(['b', 'a']), null)).toBe('no-account');
    expect(readLocalPlacements('show-1')).toEqual(EMPTY_STATE);
  });

  it('keeps another tied group of the class and replaces the one re-recorded', () => {
    addPendingFlip('show-1', flip(['b', 'a']), 'user-1');
    addPendingFlip('show-1', flip(['d', 'c']), 'user-1');
    addPendingFlip('show-1', flip(['a', 'b']), 'user-1');
    const orders = readLocalPlacements('show-1').flips[0]?.orders ?? [];
    expect(orders.map(o => o.entryIds.join(','))).toEqual(['d,c', 'a,b']);
  });

  it('retires a queued order once an online flip covers the same dogs', () => {
    addPendingFlip('show-1', flip(['b', 'a']), 'user-1');
    retireFlipOrders('show-1', 'class-1', [['a', 'b']]);
    expect(readLocalPlacements('show-1').flips).toEqual([]);
  });

  it('reports a class with a waiting flip or comparison, whichever account recorded it', () => {
    expect(classHasPendingPlacementWork('class-1')).toBe(false);
    addPendingFlip('show-1', flip(['b', 'a']), 'user-1');
    expect(classHasPendingPlacementWork('class-1')).toBe(true);
    expect(classHasPendingPlacementWork('class-2')).toBe(false);
  });

  it('does not let another account dismiss a notice', () => {
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'user-1',
      notices: [{ id: 'n1', classId: 'class-1', className: 'x', lines: ['y'] }],
    });
    dismissPlacementNotice('show-1', 'n1', 'user-2');
    expect(readLocalPlacements('show-1').notices).toHaveLength(1);
    dismissPlacementNotice('show-1', 'n1', 'user-1');
    expect(readLocalPlacements('show-1').notices).toEqual([]);
  });

  it('reports a failed write instead of pretending it was kept', () => {
    const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    try {
      expect(addPendingFlip('show-1', flip(['b', 'a']), 'user-1')).toBe('not-kept');
    } finally {
      spy.mockRestore();
    }
  });

  it('never lets a retired order be sent again, even when its removal could not be written', () => {
    addPendingFlip('show-9', flip(['b', 'a']), 'user-1');
    const order = readLocalPlacements('show-9').flips[0]?.orders[0];
    if (!order) throw new Error('order missing');
    expect(isFlipOrderQueued('show-9', 'class-1', order)).toBe(true);
    const fail = () => {
      throw new Error('storage blocked');
    };
    const spies = [
      vi.spyOn(localStorage, 'setItem').mockImplementation(fail),
      vi.spyOn(localStorage, 'removeItem').mockImplementation(fail),
    ];
    try {
      expect(retireFlipOrders('show-9', 'class-1', [['a', 'b']])).toBe(false);
    } finally {
      spies.forEach(spy => spy.mockRestore());
    }
    expect(readLocalPlacements('show-9').flips).toHaveLength(1);
    expect(isFlipOrderQueued('show-9', 'class-1', order)).toBe(false);
  });
});
