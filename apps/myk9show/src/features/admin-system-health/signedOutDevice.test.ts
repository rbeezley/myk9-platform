import { describe, it, expect, beforeEach } from 'vitest';
import { SIGNED_OUT_DEVICE_KEY, signedOutDeviceId } from './signedOutDevice';

describe('signedOutDeviceId', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('keeps one id through a day and replaces it at 3 AM Central', () => {
    const first = signedOutDeviceId(new Date('2026-12-22T10:00:00Z'));
    expect(signedOutDeviceId(new Date('2026-12-23T08:59:00Z'))).toBe(first);
    const next = signedOutDeviceId(new Date('2026-12-23T09:00:01Z'));
    expect(next).not.toBe(first);
    expect(window.localStorage.getItem(SIGNED_OUT_DEVICE_KEY)).toBe(`2026-12-23 ${next}`);
  });
});
