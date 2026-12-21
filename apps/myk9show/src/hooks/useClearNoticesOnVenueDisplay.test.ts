import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@/test/utils/testUtils';
import { VENUE_DISPLAY_HELD_TAG } from '@/swVenueDisplay';
import { useClearNoticesOnVenueDisplay } from './useClearNoticesOnVenueDisplay';

describe('useClearNoticesOnVenueDisplay', () => {
  const originalServiceWorker = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker');
  let visibility: DocumentVisibilityState = 'visible';
  let shown: { tag: string; close: ReturnType<typeof vi.fn> }[] = [];
  const getNotifications = vi.fn(async () => shown);

  function setVisibility(state: DocumentVisibilityState) {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  }

  beforeEach(() => {
    visibility = 'visible';
    shown = [];
    getNotifications.mockClear();
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { ready: Promise.resolve({ getNotifications }) },
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalServiceWorker) {
      Object.defineProperty(navigator, 'serviceWorker', originalServiceWorker);
    } else {
      Reflect.deleteProperty(navigator, 'serviceWorker');
    }
  });

  it('closes earlier notices when a visible board opens, keeping the neutral one', async () => {
    const earlier = { tag: 'waitlist_offer', close: vi.fn() };
    const held = { tag: VENUE_DISPLAY_HELD_TAG, close: vi.fn() };
    shown = [earlier, held];

    renderHook(() => useClearNoticesOnVenueDisplay(true));

    await waitFor(() => expect(earlier.close).toHaveBeenCalledOnce());
    expect(held.close).not.toHaveBeenCalled();
  });

  it('closes notices again when the board comes back into view', async () => {
    visibility = 'hidden';
    renderHook(() => useClearNoticesOnVenueDisplay(true));
    expect(getNotifications).not.toHaveBeenCalled();

    const arrivedWhileHidden = { tag: 'message', close: vi.fn() };
    shown = [arrivedWhileHidden];
    setVisibility('visible');

    await waitFor(() => expect(arrivedWhileHidden.close).toHaveBeenCalledOnce());
  });

  it('leaves notices alone on personal pages', async () => {
    const earlier = { tag: 'waitlist_offer', close: vi.fn() };
    shown = [earlier];

    renderHook(() => useClearNoticesOnVenueDisplay(false));
    setVisibility('visible');
    await Promise.resolve();

    expect(getNotifications).not.toHaveBeenCalled();
    expect(earlier.close).not.toHaveBeenCalled();
  });

  it('stops listening once the board closes', async () => {
    const { rerender } = renderHook(({ board }) => useClearNoticesOnVenueDisplay(board), {
      initialProps: { board: true },
    });
    await waitFor(() => expect(getNotifications).toHaveBeenCalledOnce());

    rerender({ board: false });
    setVisibility('visible');
    await Promise.resolve();

    expect(getNotifications).toHaveBeenCalledOnce();
  });

  it('does nothing where the browser has no service worker', () => {
    Reflect.deleteProperty(navigator, 'serviceWorker');
    expect(() => renderHook(() => useClearNoticesOnVenueDisplay(true))).not.toThrow();
  });
});
