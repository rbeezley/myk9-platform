import { describe, expect, it } from 'vitest';
import { judgeOfflineLineText } from '../judgeOfflineLineText';

const ready = { ready: true, missing: [], asOf: 1 };
const notReady = { ready: false, missing: ['entries'], asOf: null };

describe('judgeOfflineLineText', () => {
  it('says nothing while readiness is unknown', () => {
    expect(
      judgeOfflineLineText({ readiness: null, primeFailed: false, classCount: 2, dogCount: 14 })
    ).toBeNull();
  });

  it('names the classes and dogs saved when ready', () => {
    expect(
      judgeOfflineLineText({ readiness: ready, primeFailed: false, classCount: 2, dogCount: 14 })
    ).toEqual({ tone: 'ready', text: 'Ready for offline: 2 classes, 14 dogs saved' });
  });

  it('uses singular nouns and the show name', () => {
    expect(
      judgeOfflineLineText({
        readiness: ready,
        primeFailed: false,
        classCount: 1,
        dogCount: 1,
        showName: 'Spring Trial',
      })?.text
    ).toBe('Spring Trial · Ready for offline: 1 class, 1 dog saved');
  });

  it('warns plainly when the device is not ready', () => {
    const line = judgeOfflineLineText({
      readiness: notReady,
      primeFailed: false,
      classCount: 2,
      dogCount: 14,
    });
    expect(line?.tone).toBe('warning');
    expect(line?.text).toMatch(/not saved on this device/);
  });

  it('reports a failed save', () => {
    expect(
      judgeOfflineLineText({ readiness: notReady, primeFailed: true, classCount: 2, dogCount: 14 })
        ?.text
    ).toMatch(/Couldn't save/);
  });
});

describe('judgeOfflineLineText edge cases', () => {
  it('leaves the dog count out when entry counts are unavailable', () => {
    expect(
      judgeOfflineLineText({ readiness: ready, primeFailed: false, classCount: 2, dogCount: null })
        ?.text
    ).toBe('Ready for offline: 2 classes saved');
  });

  it('says it is offline instead of offering a save that cannot work', () => {
    expect(
      judgeOfflineLineText({
        readiness: notReady,
        primeFailed: false,
        isOnline: false,
        classCount: 2,
        dogCount: 14,
      })?.text
    ).toMatch(/you are offline/);
  });

  it('counts the classes as saved when only the blank registry forms are missing', () => {
    const line = judgeOfflineLineText({
      readiness: { ready: false, missing: ['official forms'], asOf: null },
      primeFailed: false,
      classCount: 2,
      dogCount: 5,
    });

    expect(line).toEqual({ tone: 'ready', text: 'Ready for offline: 2 classes, 5 dogs saved' });
  });
});
