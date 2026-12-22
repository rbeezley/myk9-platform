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

  it('turns at 3 AM by the Central clock on the day the clocks go back', () => {
    // 2026-11-01: 2:30 AM is standard time, three and a half hours after midnight.
    const before = signedOutDeviceId(new Date('2026-11-01T01:00:00Z'));
    expect(signedOutDeviceId(new Date('2026-11-01T08:30:00Z'))).toBe(before);
    expect(signedOutDeviceId(new Date('2026-11-01T09:00:01Z'))).not.toBe(before);
  });
});
