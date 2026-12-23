import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSyncNote } from '../ShowSyncStatus';

const mocks = vi.hoisted(() => ({
  sync: {
    status: 'synced' as 'synced' | 'pending' | 'offline' | 'error' | 'conflict',
    queueSize: 0,
    queueKnown: true,
    unsentScoreCount: 0,
    otherChangeCount: 0,
    refusedCount: 0,
    isOnline: true,
    conflictCount: 0,
    errorCount: 0,
  },
}));

vi.mock('@/hooks/useGlobalSyncStatus', () => ({
  useGlobalSyncStatus: () => mocks.sync,
}));

function setUnsent(scores: number, others: number, refused = 0) {
  mocks.sync.unsentScoreCount = scores;
  mocks.sync.otherChangeCount = others;
  mocks.sync.refusedCount = refused;
  mocks.sync.queueSize = scores + others;
}

const label = () => renderHook(() => useSyncNote()).result.current.label;

describe('useSyncNote', () => {
  beforeEach(() => {
    mocks.sync.status = 'synced';
    mocks.sync.isOnline = true;
    mocks.sync.queueKnown = true;
    setUnsent(0, 0);
  });

  it('waits for sync to finish even after the queue empties', () => {
    mocks.sync.status = 'pending';
    expect(label()).toBe('Checking for changes…');
    mocks.sync.status = 'error';
    expect(label()).toBe('Some changes need attention');
    mocks.sync.status = 'synced';
    expect(label()).toBe('All changes saved');
  });

  it('uses calm, truthful offline and pending-save wording', () => {
    mocks.sync.status = 'offline';
    mocks.sync.isOnline = false;
    expect(renderHook(() => useSyncNote()).result.current).toEqual({
      label: 'Offline · scores saved on this device',
      needsAttention: false,
      unsentScoreCount: 0,
      allSaved: expect.any(Boolean),
    });

    setUnsent(0, 3);
    expect(label()).toBe('Offline · 3 changes saved on this device');

    mocks.sync.status = 'pending';
    mocks.sync.isOnline = true;
    setUnsent(0, 2);
    expect(label()).toBe('2 changes saved on this device');

    setUnsent(0, 1);
    expect(label()).toBe('1 change saved on this device');

    mocks.sync.status = 'conflict';
    expect(renderHook(() => useSyncNote()).result.current).toEqual({
      label: 'Some changes need attention',
      needsAttention: true,
      unsentScoreCount: 0,
      allSaved: expect.any(Boolean),
    });

    mocks.sync.status = 'synced';
    setUnsent(0, 0);
    expect(renderHook(() => useSyncNote()).result.current).toEqual({
      label: 'All changes saved',
      needsAttention: false,
      unsentScoreCount: 0,
      allSaved: expect.any(Boolean),
    });
  });

  // MYK9-2011: the count is in scores, and a refused score is still counted.
  it('counts one dog scored as one score, offline and online', () => {
    mocks.sync.status = 'offline';
    mocks.sync.isOnline = false;
    setUnsent(1, 0);
    expect(label()).toBe('Offline · 1 score not sent yet');

    mocks.sync.status = 'pending';
    mocks.sync.isOnline = true;
    setUnsent(2, 1);
    expect(label()).toBe('2 scores and 1 other change not sent yet');
  });

  it('never says all changes are saved while a refused score is on the device', () => {
    mocks.sync.status = 'pending';
    setUnsent(1, 0, 1);
    expect(renderHook(() => useSyncNote()).result.current).toEqual({
      label: '1 score not sent yet',
      needsAttention: true,
      unsentScoreCount: 1,
      allSaved: expect.any(Boolean),
    });
  });

  it('flags a refused change that is not a score as needing attention', () => {
    mocks.sync.status = 'pending';
    setUnsent(0, 1, 1);
    expect(renderHook(() => useSyncNote()).result.current).toMatchObject({
      label: 'Some changes need attention',
      needsAttention: true,
    });
  });

  // MYK9-3428 review: every state, so the quiet header can never swallow one that needs words.
  it.each([
    // status, queue read, waiting, all saved
    ['synced', true, 0, true],
    ['pending', true, 0, true],
    ['pending', false, 0, false],
    ['pending', true, 1, false],
    ['synced', true, 1, false],
    ['offline', true, 0, false],
    ['error', true, 0, false],
    ['conflict', true, 0, false],
  ] as const)('%s, read %s, %i waiting: allSaved %s', (status, known, waiting, expected) => {
    mocks.sync.status = status;
    mocks.sync.queueKnown = known;
    setUnsent(0, waiting);
    expect(renderHook(() => useSyncNote()).result.current.allSaved).toBe(expected);
  });
});
