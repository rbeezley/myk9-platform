import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { STRIPE_HANDOFF_STALL_MS, useStripeHandoff } from '../useStripeHandoff';

const restored = () =>
  window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));

beforeEach(() => {
  Object.defineProperty(window, 'location', {
    value: { ...window.location, assign: vi.fn() },
    writable: true,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useStripeHandoff (MYK9-3283)', () => {
  it('sends the browser to the link and holds "opening" while it goes', async () => {
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));

    let error: string | null = 'unset';
    await act(async () => {
      error = await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    expect(error).toBeNull();
    expect(window.location.assign).toHaveBeenCalledWith('https://connect.stripe.com/setup/x');
    expect(result.current.isOpening).toBe(true);
  });

  it('back from Stripe (page restored from cache) offers the button again and rereads', async () => {
    const onReturn = vi.fn();
    const { result } = renderHook(() => useStripeHandoff(onReturn));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    act(() => restored());

    expect(result.current.isOpening).toBe(false);
    expect(onReturn).toHaveBeenCalledTimes(1);
    // And a fresh press makes a fresh link.
    const makeUrl = vi.fn(async () => 'https://connect.stripe.com/setup/y');
    await act(async () => {
      await result.current.open(makeUrl);
    });
    expect(makeUrl).toHaveBeenCalledTimes(1);
  });

  it('a normal page load (not from cache) changes nothing', () => {
    const onReturn = vi.fn();
    renderHook(() => useStripeHandoff(onReturn));

    act(() => {
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }));
    });

    expect(onReturn).not.toHaveBeenCalled();
  });

  it('a page still here after the stall limit offers the button again', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });
    expect(result.current.isOpening).toBe(true);

    act(() => vi.advanceTimersByTime(STRIPE_HANDOFF_STALL_MS - 1));
    expect(result.current.isOpening).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.isOpening).toBe(false);
  });

  it('a second press while the link is being made does nothing', async () => {
    let resolve: (url: string) => void = () => {};
    const makeUrl = vi.fn(() => new Promise<string>(r => (resolve = r)));
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));

    let first: Promise<string | null> = Promise.resolve(null);
    act(() => {
      first = result.current.open(makeUrl);
    });
    await act(async () => {
      await result.current.open(makeUrl);
    });
    expect(makeUrl).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve('https://connect.stripe.com/setup/x');
      await first;
    });
    expect(window.location.assign).toHaveBeenCalledTimes(1);
  });

  it('a failed link returns its message and offers the button again at once', async () => {
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));

    let error: string | null = null;
    await act(async () => {
      error = await result.current.open(async () => {
        throw new Error("We couldn't reach Stripe just now.");
      });
    });

    expect(error).toBe("We couldn't reach Stripe just now.");
    expect(result.current.isOpening).toBe(false);
    expect(window.location.assign).not.toHaveBeenCalled();
  });
});
