// @vitest-environment jsdom
// MYK9-3884: run against the real toaster, because a dismissal and a re-raise of the same id can
// cancel each other out and a mocked `toast` cannot show that.
import { act, render, screen } from '@testing-library/react';
import { Toaster, toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_SAVED_MESSAGE } from '@/lib/offlineCopy';
import { NetworkStatusProvider } from './NetworkStatusProvider';

function setOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value, configurable: true });
  act(() => {
    window.dispatchEvent(new Event(value ? 'online' : 'offline'));
  });
}

// In steps, because the toaster starts its next timer only after React has rendered the last one.
function wait(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 50) {
    act(() => {
      vi.advanceTimersByTime(50);
    });
  }
}

describe('offline toast against the real toaster', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  });
  afterEach(() => {
    act(() => {
      toast.dismiss();
    });
    wait(1000);
    vi.useRealTimers();
    Object.defineProperty(window.navigator, 'onLine', { value: true, configurable: true });
  });

  it('is gone after reconnect, and returns when the signal drops again half a second later', () => {
    render(
      <NetworkStatusProvider>
        <Toaster />
      </NetworkStatusProvider>
    );

    setOnline(false);
    wait(50);
    expect(screen.getByText(OFFLINE_SAVED_MESSAGE)).toBeTruthy();

    setOnline(true);
    wait(1000);
    expect(screen.queryByText(OFFLINE_SAVED_MESSAGE)).toBeNull();

    setOnline(false);
    wait(500);
    setOnline(true);
    wait(500);
    setOnline(false);
    wait(1000);
    expect(screen.getAllByText(OFFLINE_SAVED_MESSAGE)).toHaveLength(1);
  });
});
