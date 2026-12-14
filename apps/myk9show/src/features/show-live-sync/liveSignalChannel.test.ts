import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const channel = { on: vi.fn(), subscribe: vi.fn() };
  channel.on.mockReturnValue(channel);
  return {
    channel,
    setAuth: vi.fn(),
    getChannels: vi.fn(),
    create: vi.fn(),
    remove: vi.fn(),
  };
});

vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    realtime: { setAuth: mocks.setAuth },
    getChannels: mocks.getChannels,
    channel: mocks.create,
    removeChannel: mocks.remove,
  },
}));

import {
  announcementChangesTopic,
  parseIdSignal,
  subscribeToLiveSignal,
} from './liveSignalChannel';

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

describe('liveSignalChannel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.channel.on.mockReturnValue(mocks.channel);
    mocks.setAuth.mockResolvedValue(undefined);
    mocks.create.mockReturnValue(mocks.channel);
    mocks.getChannels.mockReturnValue([]);
    mocks.remove.mockResolvedValue('ok');
  });

  it('joins one private channel per topic after auth, shared by every listener', async () => {
    const stopA = subscribeToLiveSignal('shows:changes', 'show_change', vi.fn());
    const stopB = subscribeToLiveSignal('shows:changes', 'show_change', vi.fn());
    await flush();

    expect(mocks.setAuth).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith('shows:changes', { config: { private: true } });
    expect(mocks.channel.on).toHaveBeenCalledWith(
      'broadcast',
      { event: 'show_change' },
      expect.any(Function)
    );

    stopA();
    expect(mocks.remove).not.toHaveBeenCalled();
    stopB();
    expect(mocks.remove).toHaveBeenCalledWith(mocks.channel);
  });

  it('passes each payload to every listener', async () => {
    const first = vi.fn();
    const second = vi.fn();
    const stopFirst = subscribeToLiveSignal('t:payload', 'e', first);
    const stopSecond = subscribeToLiveSignal('t:payload', 'e', second);
    await flush();

    const handler = mocks.channel.on.mock.calls[0]?.[2] as (m: { payload: unknown }) => void;
    handler({ payload: { id: 'x', op: 'INSERT' } });

    expect(first).toHaveBeenCalledWith({ id: 'x', op: 'INSERT' });
    expect(second).toHaveBeenCalledWith({ id: 'x', op: 'INSERT' });
    stopFirst();
    stopSecond();
  });

  it('never joins when every listener left while auth was resolving', async () => {
    subscribeToLiveSignal('t:early', 'e', vi.fn())();
    await flush();

    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('reports CHANNEL_ERROR when auth fails', async () => {
    mocks.setAuth.mockRejectedValue(new Error('no session'));
    const status = vi.fn();
    const stop = subscribeToLiveSignal('t:auth', 'e', vi.fn(), status);
    await flush();

    expect(status).toHaveBeenCalledWith('CHANNEL_ERROR');
    stop();
  });

  it('removes a stale same-topic channel before joining', async () => {
    const stale = { topic: 'realtime:t:stale' };
    mocks.getChannels.mockReturnValue([stale]);
    const stop = subscribeToLiveSignal('t:stale', 'e', vi.fn());
    await flush();

    expect(mocks.remove).toHaveBeenCalledWith(stale);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    stop();
  });

  it('lets the next subscriber retry after an auth failure', async () => {
    mocks.setAuth.mockRejectedValueOnce(new Error('offline'));
    const first = subscribeToLiveSignal('t:retry', 'e', vi.fn());
    await flush();
    const second = subscribeToLiveSignal('t:retry', 'e', vi.fn());
    await flush();

    expect(mocks.create).toHaveBeenCalledTimes(1);
    first();
    second();
  });

  it('builds the per-show announcement topic', () => {
    expect(announcementChangesTopic('abc')).toBe('show:abc:announcements');
  });

  it('parses only id signals', () => {
    expect(parseIdSignal({ id: 'a', op: 'DELETE' })).toEqual({ id: 'a', op: 'DELETE' });
    expect(parseIdSignal({ id: 'a' })).toEqual({ id: 'a', op: 'UPDATE' });
    expect(parseIdSignal({ op: 'DELETE' })).toBeNull();
    expect(parseIdSignal({ id: '' })).toBeNull();
    expect(parseIdSignal(null)).toBeNull();
    expect(parseIdSignal([])).toBeNull();
  });
});
