import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { createElement, type ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

const rpc = vi.hoisted(() => vi.fn());
const auth = vi.hoisted(() => ({ user: { id: 'u1' } as { id: string } | null }));
vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));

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
    setVisibility('visible');
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends the first beat after a random delay, then one every 2 minutes', () => {
    mount('/', () => 0.5);
    expect(rpc).not.toHaveBeenCalled();
    vi.advanceTimersByTime(HEARTBEAT_MAX_START_DELAY_MS / 2);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('record_app_heartbeat', {});
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('names the show when the address is inside one', () => {
    mount(`/at-show/${SHOW}/dogs`);
    vi.advanceTimersByTime(1);
    expect(rpc).toHaveBeenCalledWith('record_app_heartbeat', { p_show_id: SHOW });
  });

  it('sends nothing for a signed-out visitor', () => {
    auth.user = null;
    mount();
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('skips beats while the tab is hidden and stops after unmount', () => {
    const { unmount } = mount();
    setVisibility('hidden');
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);
    expect(rpc).not.toHaveBeenCalled();
    setVisibility('visible');
    unmount();
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 2);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a skipped hidden tick does not delay the beat when the tab comes back', () => {
    mount();
    vi.advanceTimersByTime(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    setVisibility('hidden');
    vi.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(rpc).toHaveBeenCalledTimes(1);
    setVisibility('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('beats at once when a tab that slept comes back, and survives a failed call', () => {
    rpc.mockRejectedValue(new Error('offline'));
    mount();
    vi.advanceTimersByTime(1);
    expect(rpc).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.now() + HEARTBEAT_INTERVAL_MS + 1);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
