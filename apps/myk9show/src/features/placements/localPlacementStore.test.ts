import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  classHasPendingPlacementWork,
  dismissPlacementNotice,
  hasAnyLocalPlacementWork,
  readLocalPlacements,
  updateLocalPlacements,
  writeLocalPlacements,
  EMPTY_STATE,
} from './localPlacementStore';

const snapshot = {
  classId: 'class-1',
  className: 'Container Novice',
  entries: { a: { placement: 1, tie: null, label: 'Armband 1, Rex' } },
};

describe('localPlacementStore (MYK9-3130)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('reports a class with a waiting comparison, whichever account recorded it', () => {
    expect(classHasPendingPlacementWork('class-1')).toBe(false);
    writeLocalPlacements('show-1', {
      ...EMPTY_STATE,
      userId: 'user-1',
      snapshots: { 'class-1': snapshot },
    });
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
    expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
    dismissPlacementNotice('show-1', 'n1', 'user-1');
    expect(readLocalPlacements('show-1', 'user-1').notices).toEqual([]);
  });

  describe('two accounts on one laptop (MYK9-3162)', () => {
    const snap = (classId: string) => ({ classId, className: 'x', entries: {} });

    it("keeps each account's snapshots apart, and neither sees the other's", () => {
      updateLocalPlacements('show-1', 'user-1', s => ({
        ...s,
        snapshots: { 'class-1': snap('class-1') },
      }));
      updateLocalPlacements('show-1', 'user-2', s => ({
        ...s,
        snapshots: { 'class-2': snap('class-2') },
      }));
      expect(Object.keys(readLocalPlacements('show-1', 'user-1').snapshots)).toEqual(['class-1']);
      expect(Object.keys(readLocalPlacements('show-1', 'user-2').snapshots)).toEqual(['class-2']);
      expect(readLocalPlacements('show-1', null)).toEqual(EMPTY_STATE);
    });

    it('lets one account finish while the other keeps waiting, and posting waits for both', () => {
      updateLocalPlacements('show-1', 'user-1', s => ({
        ...s,
        snapshots: { 'class-1': snap('class-1') },
      }));
      updateLocalPlacements('show-1', 'user-2', s => ({
        ...s,
        snapshots: { 'class-1': snap('class-1') },
      }));
      updateLocalPlacements('show-1', 'user-1', s => ({ ...s, snapshots: {} }));
      expect(readLocalPlacements('show-1', 'user-1')).toEqual({ ...EMPTY_STATE, userId: null });
      expect(classHasPendingPlacementWork('class-1')).toBe(true);
      updateLocalPlacements('show-1', 'user-2', s => ({ ...s, snapshots: {} }));
      expect(classHasPendingPlacementWork('class-1')).toBe(false);
      expect(hasAnyLocalPlacementWork('show-1')).toBe(false);
    });

    it('hands work stored before accounts were tracked to the first account that saves', () => {
      localStorage.setItem(
        'myk9.localPlacements.v1:show-1',
        JSON.stringify({
          userId: null,
          snapshots: { 'class-1': snap('class-1') },
          notices: [{ id: 'old', classId: 'class-1', className: 'x', lines: ['y'] }],
        })
      );
      expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
      updateLocalPlacements('show-1', 'user-1', s => s);
      expect(readLocalPlacements('show-1', 'user-2')).toEqual(EMPTY_STATE);
      expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
    });

    it('persists the hand-over on the first read, so a second account signing in finds it taken', () => {
      localStorage.setItem(
        'myk9.localPlacements.v1:show-1',
        JSON.stringify({
          userId: null,
          snapshots: {},
          notices: [{ id: 'old', classId: 'class-1', className: 'x', lines: ['y'] }],
        })
      );
      expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
      // Nothing saved in between: user-2 still finds nothing, and cannot dismiss user-1's notice.
      expect(readLocalPlacements('show-1', 'user-2')).toEqual(EMPTY_STATE);
      dismissPlacementNotice('show-1', 'old', 'user-2');
      expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
    });

    it('shows nobody the legacy work, and keeps it untouched, when the hand-over cannot be saved', () => {
      const stored = JSON.stringify({
        userId: null,
        snapshots: {},
        notices: [{ id: 'old', classId: 'class-1', className: 'x', lines: ['y'] }],
      });
      localStorage.setItem('myk9.localPlacements.v1:show-1', stored);
      const spy = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      try {
        expect(readLocalPlacements('show-1', 'user-1')).toEqual(EMPTY_STATE);
        expect(readLocalPlacements('show-1', 'user-2')).toEqual(EMPTY_STATE);
        dismissPlacementNotice('show-1', 'old', 'user-2');
      } finally {
        spy.mockRestore();
      }
      expect(localStorage.getItem('myk9.localPlacements.v1:show-1')).toBe(stored);
      expect(readLocalPlacements('show-1', 'user-1').notices).toHaveLength(1);
    });
    it("reads the first stored format as that account's work", () => {
      localStorage.setItem(
        'myk9.localPlacements.v1:show-1',
        JSON.stringify({ userId: 'user-1', snapshots: { 'class-1': snap('class-1') }, notices: [] })
      );
      expect(Object.keys(readLocalPlacements('show-1', 'user-1').snapshots)).toEqual(['class-1']);
      expect(readLocalPlacements('show-1', 'user-2')).toEqual(EMPTY_STATE);
    });
  });
});
