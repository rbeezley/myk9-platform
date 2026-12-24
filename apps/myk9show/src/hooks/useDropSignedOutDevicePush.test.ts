import { describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';

const drop = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock('@/services/notifications/releaseDevicePush', () => ({ dropStaleDevicePush: drop }));

import { useDropSignedOutDevicePush } from './useDropSignedOutDevicePush';

describe('useDropSignedOutDevicePush', () => {
  it('checks on start and again on reconnect, until unmounted', () => {
    const { unmount } = renderHook(() => useDropSignedOutDevicePush());
    expect(drop).toHaveBeenCalledTimes(1);

    window.dispatchEvent(new Event('online'));
    expect(drop).toHaveBeenCalledTimes(2);

    unmount();
    window.dispatchEvent(new Event('online'));
    expect(drop).toHaveBeenCalledTimes(2);
  });

  it('survives a browser that refuses access to the service worker', () => {
    vi.stubGlobal('navigator', {
      get serviceWorker(): never {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    expect(() => renderHook(() => useDropSignedOutDevicePush())).not.toThrow();

    vi.unstubAllGlobals();
  });
});
