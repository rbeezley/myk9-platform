import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { STRIPE_HANDOFF_STALL_MS, useStripeHandoff } from '../useStripeHandoff';

/** Longer than any wait the hand-off could plausibly use. */
const LONG_WAIT_MS = 120_000;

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

  it('a page that never left offers the button again after the stall limit', async () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    act(() => vi.advanceTimersByTime(STRIPE_HANDOFF_STALL_MS - 1));
    expect(result.current.isOpening).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.isOpening).toBe(false);
  });

  it('a slow link keeps the one-press guard (Codex round 1)', async () => {
    vi.useFakeTimers();
    let resolve: (url: string) => void = () => {};
    const makeUrl = vi.fn(() => new Promise<string>(r => (resolve = r)));
    const { result } = renderHook(() => useStripeHandoff(vi.fn()));

    let first: Promise<string | null> = Promise.resolve(null);
    act(() => {
      first = result.current.open(makeUrl);
    });
    act(() => vi.advanceTimersByTime(LONG_WAIT_MS));
    expect(result.current.isOpening).toBe(true);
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

  it('the installed app closing Stripe over the page (hidden, then shown) is a return', async () => {
    const onReturn = vi.fn();
    const { result } = renderHook(() => useStripeHandoff(onReturn));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(result.current.isOpening).toBe(true);
    visibility.mockReturnValue('visible');
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    visibility.mockRestore();

    expect(result.current.isOpening).toBe(false);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it('losing focus to Stripe and getting it back is a return', async () => {
    const onReturn = vi.fn();
    const { result } = renderHook(() => useStripeHandoff(onReturn));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    act(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });

    expect(result.current.isOpening).toBe(false);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it('a long stay on Stripe in the installed app still counts as a return (Codex round 2)', async () => {
    vi.useFakeTimers();
    const onReturn = vi.fn();
    const { result } = renderHook(() => useStripeHandoff(onReturn));
    await act(async () => {
      await result.current.open(async () => 'https://connect.stripe.com/setup/x');
    });

    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    act(() => vi.advanceTimersByTime(LONG_WAIT_MS));
    expect(result.current.isOpening).toBe(true);

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.isOpening).toBe(false);
    expect(onReturn).toHaveBeenCalledTimes(1);
  });

  it('focus with no leave first, or before the browser was sent, changes nothing', async () => {
    const onReturn = vi.fn();
    let resolve: (url: string) => void = () => {};
    const { result } = renderHook(() => useStripeHandoff(onReturn));

    let first: Promise<string | null> = Promise.resolve(null);
    act(() => {
      first = result.current.open(() => new Promise<string>(r => (resolve = r)));
    });
    // A password prompt while the link is made can take focus: not a return.
    act(() => {
      window.dispatchEvent(new Event('blur'));
      window.dispatchEvent(new Event('focus'));
    });
    expect(result.current.isOpening).toBe(true);

    await act(async () => {
      resolve('https://connect.stripe.com/setup/x');
      await first;
    });
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(result.current.isOpening).toBe(true);
    expect(onReturn).not.toHaveBeenCalled();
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
