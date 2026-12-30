import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const info = vi.hoisted(() => vi.fn());
const stored = vi.hoisted(() => vi.fn(() => false));
vi.mock('@/lib/notifications', () => ({ notifications: { info } }));
vi.mock('@/services/notifications/releaseDevicePush', () => ({
  dropSignedOutDevicePush: vi.fn(async () => undefined),
  hasStoredAccount: stored,
}));

import {
  noteRingAlertsEnded,
  noteRingAlertsSignOut,
} from '@/services/notifications/ringAlertsOffNotice';
import { useDropSignedOutDevicePush } from './useDropSignedOutDevicePush';

describe('useDropSignedOutDevicePush sign-out message (MYK9-3817)', () => {
  beforeEach(() => {
    localStorage.clear();
    info.mockClear();
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('says once, after the reload, that ring alerts stop', () => {
    noteRingAlertsSignOut();
    renderHook(() => useDropSignedOutDevicePush());
    renderHook(() => useDropSignedOutDevicePush());
    vi.runAllTimers();
    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      'Ring alerts will stop on this device until you sign in again.',
      expect.objectContaining({ duration: Infinity })
    );
  });

  it('says nothing while still signed in', () => {
    stored.mockReturnValueOnce(true);
    noteRingAlertsSignOut();
    renderHook(() => useDropSignedOutDevicePush());
    vi.runAllTimers();
    expect(info).not.toHaveBeenCalled();
  });

  it('leaves an expired sign-in to the sign-in page', () => {
    noteRingAlertsEnded();
    renderHook(() => useDropSignedOutDevicePush());
    vi.runAllTimers();
    expect(info).not.toHaveBeenCalled();
  });
});
