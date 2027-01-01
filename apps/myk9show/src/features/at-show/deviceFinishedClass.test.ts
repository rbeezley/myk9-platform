/**
 * MYK9-3796: a class this phone finished while its scores wait to be sent reads Completed, and
 * no class write is queued for it. The server completes it from the scores, so a queued
 * completion could only collide with a download that lands part way through them.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  updateClass: vi.fn(),
  getClass: vi.fn(),
  getEntriesByClass: vi.fn(),
  readDeviceUnsentWork: vi.fn(),
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { updateClass: mocks.updateClass, get: mocks.getClass },
  replicatedEntriesTable: { getEntriesByClass: mocks.getEntriesByClass },
  replicatedTrialsTable: { get: vi.fn() },
}));
vi.mock('@/services/replication/unsentWork', () => ({
  readDeviceUnsentWork: mocks.readDeviceUnsentWork,
}));

import { buildRingsideReplication } from './ringsideCapabilities';
import {
  forgetDeviceFinishes,
  isFinishedOnDevice,
  subscribeDeviceFinish,
  withDeviceFinish,
} from './deviceFinishedClass';

const scored = (id: string) => ({ id, classId: 'c1', isScored: true });
const waiting = (entryId: string, state = 'waiting') => ({ entryId, state });
const openClass = { id: 'c1', classStatus: 'upcoming', statusSource: 'derived' };

const complete = () => buildRingsideReplication().updateClassStatus('c1', 'completed');

describe('a class finished on this phone (MYK9-3796)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    forgetDeviceFinishes();
    mocks.updateClass.mockResolvedValue(undefined);
    mocks.getClass.mockResolvedValue(openClass);
    mocks.getEntriesByClass.mockResolvedValue([scored('e1'), scored('e2')]);
    mocks.readDeviceUnsentWork.mockResolvedValue({ scores: [waiting('e2')] });
  });

  it('queues no class write while a score waits to be sent', async () => {
    await complete();
    expect(mocks.updateClass).not.toHaveBeenCalled();
  });

  it('reads Completed without changing the stored row', async () => {
    await expect(withDeviceFinish(openClass)).resolves.toMatchObject({
      classStatus: 'completed',
    });
    expect(openClass.classStatus).toBe('upcoming');
    expect(mocks.updateClass).not.toHaveBeenCalled();
  });

  it.each([
    ['every score is sent', () => mocks.readDeviceUnsentWork.mockResolvedValue({ scores: [] })],
    [
      'a score was refused',
      () =>
        mocks.readDeviceUnsentWork.mockResolvedValue({
          scores: [waiting('e1', 'refused'), waiting('e2')],
        }),
    ],
    [
      'a dog has no result',
      () => mocks.getEntriesByClass.mockResolvedValue([scored('e1'), { id: 'e2' }]),
    ],
    [
      'the status was set by hand',
      () => mocks.getClass.mockResolvedValue({ ...openClass, statusSource: 'manual' }),
    ],
    [
      'the queue cannot be read',
      () => mocks.readDeviceUnsentWork.mockRejectedValue(new Error('x')),
    ],
  ])('sends the completion as before when %s', async (_name, arrange) => {
    arrange();
    await complete();
    expect(mocks.updateClass).toHaveBeenCalledWith('c1', {
      classStatus: 'completed',
      ringPhase: null,
      ringPhaseTime: null,
    });
  });

  // The class row downloads a moment after the last score uploads.
  it('stays Completed once the scores are sent, until a dog is without a result', async () => {
    await withDeviceFinish(openClass);
    mocks.readDeviceUnsentWork.mockResolvedValue({ scores: [] });
    await expect(withDeviceFinish(openClass)).resolves.toMatchObject({ classStatus: 'completed' });

    mocks.getEntriesByClass.mockResolvedValue([scored('e1'), scored('e2'), { id: 'e3' }]);
    await expect(withDeviceFinish(openClass)).resolves.toBe(openClass);
  });

  it('gives that up when a score is refused', async () => {
    await withDeviceFinish(openClass);
    mocks.readDeviceUnsentWork.mockResolvedValue({ scores: [waiting('e2', 'refused')] });
    await expect(withDeviceFinish(openClass)).resolves.toBe(openClass);
  });

  it('tells readers when the unsent queue changes', () => {
    const listener = vi.fn();
    const stop = subscribeDeviceFinish(listener);
    window.dispatchEvent(new Event('replication:upload-complete'));
    stop();
    window.dispatchEvent(new Event('replication:upload-complete'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('never suppresses another status', async () => {
    await buildRingsideReplication().updateClassStatus('c1', 'in_progress');
    expect(mocks.updateClass).toHaveBeenCalledTimes(1);
  });

  it('leaves a cancelled class alone', () => {
    const facts = { expected: 2, accounted: 2, waiting: 1, refused: 0 };
    expect(isFinishedOnDevice({ id: 'c1', classStatus: 'cancelled' }, facts)).toBe(false);
    expect(isFinishedOnDevice({ id: 'c1', classStatus: 'in_progress' }, facts)).toBe(true);
  });
});
