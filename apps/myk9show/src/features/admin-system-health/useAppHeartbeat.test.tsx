import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

const rpc = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  loading: false,
}));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: auth.user, loading: auth.loading }),
}));

import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_MAX_START_DELAY_MS,
  useAppHeartbeat,
} from './useAppHeartbeat';

const SHOW = '0b6f7c8e-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const at =
  (path: string) =>
  ({ children }: { children: ReactNode }) =>
    createElement(MemoryRouter, { initialEntries: [path] }, children);
const mount = (path = '/', random: () => number = () => 0) =>
  renderHook(() => useAppHeartbeat(random), { wrapper: at(path) });

const setVisibility = (state: 'visible' | 'hidden') =>
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });

describe('useAppHeartbeat', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    rpc.mockReset().mockResolvedValue({ error: null });
    auth.user = { id: 'u1' };
    auth.loading = false;
    window.localStorage.clear();
    setVisibility('visible');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  it('sends the first beat after a random delay, then one every 2 minutes', async () => {
    mount('/', () => 0.5);
    expect(rpc).not.toHaveBeenCalled();
    await tick(HEARTBEAT_MAX_START_DELAY_MS / 2);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('record_app_heartbeat', {});
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('names the show when the address is inside one', async () => {
    mount(`/at-show/${SHOW}/dogs`);
    await tick(1);
    expect(rpc).toHaveBeenCalledWith('record_app_heartbeat', { p_show_id: SHOW });
  });

  it('counts a signed-out device under a random id, never as an account', async () => {
    auth.user = null;
    mount(`/shows/${SHOW}`);
    await tick(1);
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(2);
    const [[, first], [, second]] = rpc.mock.calls;
    expect(rpc).toHaveBeenCalledWith('record_signed_out_heartbeat', {
      p_device_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      p_show_id: SHOW,
    });
    expect(second).toEqual(first);
    expect(rpc).not.toHaveBeenCalledWith('record_app_heartbeat', expect.anything());
  });

  it('sends nothing until the session is restored', async () => {
    auth.user = null;
    auth.loading = true;
    mount();
    await tick(HEARTBEAT_INTERVAL_MS * 3);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('skips beats while the tab is hidden and stops after unmount', async () => {
    const { unmount } = mount();
    setVisibility('hidden');
    await tick(HEARTBEAT_INTERVAL_MS * 2);
    expect(rpc).not.toHaveBeenCalled();
    setVisibility('visible');
    unmount();
    await tick(HEARTBEAT_INTERVAL_MS * 2);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a skipped hidden tick does not delay the beat when the tab comes back', async () => {
    mount();
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    setVisibility('hidden');
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('survives a failed call and does not re-beat on a visibility change right after it', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    mount();
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('beats at once when a tab that slept comes back', async () => {
    mount();
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    setVisibility('hidden');
    await tick(HEARTBEAT_INTERVAL_MS * 2);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not stack a second beat while the first is still pending', async () => {
    rpc.mockReturnValue(new Promise(() => {}));
    mount();
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + 30_000);
    document.dispatchEvent(new Event('visibilitychange'));
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('treats a beat pending past the stale threshold as failed and backs off before the next', async () => {
    rpc.mockReturnValue(new Promise(() => {}));
    mount();
    await tick(1);
    // Abandoned at 60 s, then the failure wait (2 min base x2, at least 80%) applies.
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(1);
    await tick(HEARTBEAT_INTERVAL_MS * 3);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('backs off after a failed beat, then recovers after a success', async () => {
    rpc.mockResolvedValue({ error: { message: '504' } });
    mount();
    await tick(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    // The normal 2-minute tick is now inside the backoff window (at least 192 s).
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ error: null });
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(2);
    await tick(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(3);
  });
});
