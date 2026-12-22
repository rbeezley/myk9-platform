import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  BATCH_WINDOW_MS,
  JOIN_WAIT_MS,
  REJOIN_JITTER_MS,
  RETRY_BASE_MS,
  RETRY_MAX_MS,
  type AnnouncementPrincipal,
} from '../announcementSync';
import { subscribeToLiveSignal } from '@/features/show-live-sync/liveSignalChannel';
import { useAnnouncementStore } from '../announcementStore';
import type { ShowAnnouncement } from '@/types/announcement-types';

// Mock query functions
vi.mock('@/services/database/announcements', () => ({
  getAnnouncementsByShows: vi.fn(),
  createAnnouncement: vi.fn(),
  updateAnnouncement: vi.fn(),
  deleteAnnouncement: vi.fn(),
  markAnnouncementRead: vi.fn(),
  markAllAnnouncementsRead: vi.fn(),
}));

// The live-signal channel is mocked: tests drive the captured listeners like broadcast messages.
const live = vi.hoisted(() => ({
  subs: [] as Array<{
    topic: string;
    event: string;
    listener: (payload: unknown) => void;
    onStatus?: (status: string) => void;
    stop: ReturnType<typeof vi.fn>;
  }>,
  addToast: vi.fn(),
}));
vi.mock('@/features/show-live-sync/liveSignalChannel', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-live-sync/liveSignalChannel')>()),
  subscribeToLiveSignal: vi.fn(
    (
      topic: string,
      event: string,
      listener: (payload: unknown) => void,
      onStatus?: (status: string) => void
    ) => {
      const stop = vi.fn();
      live.subs.push({ topic, event, listener, onStatus, stop });
      return stop;
    }
  ),
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/store/toastStore', () => ({
  useToastStore: {
    getState: () => ({ addToast: live.addToast }),
  },
}));

const { getAnnouncementsByShows, createAnnouncement: createQuery } =
  await import('@/services/database/announcements');

function makeAnnouncement(overrides: Partial<ShowAnnouncement> = {}): ShowAnnouncement {
  return {
    id: 'ann-1',
    show_id: 'show-1',
    author_id: 'user-1',
    author_role: 'secretary',
    author_name: 'Test User',
    title: 'Test',
    content: 'Content',
    priority: 'normal',
    expires_at: null,
    is_active: true,
    created_at: '2026-03-10T10:00:00Z',
    updated_at: '2026-03-10T10:00:00Z',
    is_read: false,
    ...overrides,
  };
}

const ME: AnnouncementPrincipal = { userId: 'user-1', access: 'exhibitor' };
const store = () => useAnnouncementStore.getState();
const sub = (index = 0) => live.subs[index]!;
const subscribe = (showIds: string[], principal = ME) => store().subscribe(showIds, principal);
const settle = (ms = BATCH_WINDOW_MS) => vi.advanceTimersByTimeAsync(ms);
/** Subscribes, lets every new topic join, and waits for the read. */
async function subscribeAndJoin(showIds: string[]) {
  const before = live.subs.length;
  subscribe(showIds);
  for (const added of live.subs.slice(before)) added.onStatus?.('SUBSCRIBED');
  await settle();
}

describe('announcementStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    store().unsubscribe();
    vi.clearAllMocks();
    vi.mocked(getAnnouncementsByShows).mockReset();
    vi.mocked(getAnnouncementsByShows).mockResolvedValue([]);
    live.subs.length = 0;
    useAnnouncementStore.setState({ announcements: [], unreadCount: 0, error: null });
  });

  afterEach(() => {
    store().unsubscribe();
    vi.useRealTimers();
  });

  describe('subscribe', () => {
    it('reads four shows in one request once their topics have joined', async () => {
      const shows = ['s1', 's2', 's3', 's4'];
      vi.mocked(getAnnouncementsByShows).mockResolvedValue(
        shows.map(show_id => makeAnnouncement({ id: show_id, show_id }))
      );

      await subscribeAndJoin(shows);
      await settle(60_000);

      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(1);
      expect(getAnnouncementsByShows).toHaveBeenCalledWith(shows);
      expect(store().announcements).toHaveLength(4);
      expect(store().unreadCount).toBe(4);
      expect(store().currentShowIds).toEqual(shows);
      expect(live.subs.map(s => [s.topic, s.event])).toEqual(
        shows.map(id => [`show:${id}:announcements`, 'announcement_change'])
      );
      expect(live.addToast).not.toHaveBeenCalled();
    });

    it('waits for every new topic before reading', async () => {
      subscribe(['s1', 's2']);
      sub(0).onStatus?.('SUBSCRIBED');
      await settle();
      expect(getAnnouncementsByShows).not.toHaveBeenCalled();

      sub(1).onStatus?.('SUBSCRIBED');
      await settle();
      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(1);
    });

    it('reads anyway when a join is slow, and again once it lands', async () => {
      subscribe(['s1', 's2']);
      sub(0).onStatus?.('SUBSCRIBED');
      await settle(JOIN_WAIT_MS + BATCH_WINDOW_MS);
      expect(getAnnouncementsByShows).toHaveBeenCalledWith(['s1', 's2']);

      sub(1).onStatus?.('SUBSCRIBED');
      await settle();
      expect(getAnnouncementsByShows).toHaveBeenLastCalledWith(['s2']);
      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(2);
    });

    it('reads at once when the topics are already joined', async () => {
      // A channel kept through the leave grace period reports its status as it is subscribed to.
      vi.mocked(subscribeToLiveSignal).mockImplementationOnce((_t, _e, _l, onStatus) => {
        onStatus?.('SUBSCRIBED');
        return () => undefined;
      });
      subscribe(['s1']);
      await settle();

      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(1);
    });

    it('keeps an unchanged show and reads only the added one', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([
        makeAnnouncement({ id: 'a', show_id: 's1' }),
      ]);
      await subscribeAndJoin(['s1']);
      vi.mocked(getAnnouncementsByShows).mockClear();

      await subscribeAndJoin(['s1', 's2']);

      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(1);
      expect(getAnnouncementsByShows).toHaveBeenCalledWith(['s2']);
      expect(sub(0).stop).not.toHaveBeenCalled();
      expect(store().announcements.map(a => a.id)).toEqual(['a']);
    });

    it('does nothing when asked for the shows it already listens to', async () => {
      await subscribeAndJoin(['s1', 's2']);
      vi.mocked(getAnnouncementsByShows).mockClear();

      subscribe(['s2', 's1']);
      await settle(JOIN_WAIT_MS + BATCH_WINDOW_MS);

      expect(getAnnouncementsByShows).not.toHaveBeenCalled();
      expect(live.subs).toHaveLength(2);
    });

    it('drops a removed show without reading the others again', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([
        makeAnnouncement({ id: 'a', show_id: 's1' }),
        makeAnnouncement({ id: 'b', show_id: 's2' }),
      ]);
      await subscribeAndJoin(['s1', 's2']);
      vi.mocked(getAnnouncementsByShows).mockClear();

      subscribe(['s2']);
      await settle();

      expect(sub(0).stop).toHaveBeenCalledTimes(1);
      expect(store().announcements.map(a => a.id)).toEqual(['b']);
      expect(store().unreadCount).toBe(1);
      expect(getAnnouncementsByShows).not.toHaveBeenCalled();
    });

    it('re-reads only the signalled show and toasts a new urgent announcement', async () => {
      const first = makeAnnouncement({ id: 'ann-1', show_id: 's1' });
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([first]);
      await subscribeAndJoin(['s1', 's2']);

      const urgent = makeAnnouncement({
        id: 'ann-2',
        show_id: 's1',
        priority: 'urgent',
        title: 'Ring change',
      });
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([urgent, first]);
      sub(0).listener({ id: 'ann-2', op: 'INSERT' });
      await settle();

      expect(getAnnouncementsByShows).toHaveBeenLastCalledWith(['s1']);
      expect(store().unreadCount).toBe(2);
      expect(live.addToast).toHaveBeenCalledTimes(1);
      expect(live.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ann-ann-2', title: 'Ring change' })
      );
    });

    it('drops a deleted announcement and keeps local read state on a signal', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([
        makeAnnouncement({ id: 'a', is_read: true }),
        makeAnnouncement({ id: 'b' }),
      ]);
      await subscribeAndJoin(['show-1']);

      // The server has not recorded the read yet; the device already knows it.
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([makeAnnouncement({ id: 'a' })]);
      sub().listener({ id: 'b', op: 'DELETE' });
      await settle();

      expect(store().announcements.map(a => [a.id, a.is_read])).toEqual([['a', true]]);
      expect(store().unreadCount).toBe(0);
    });

    it('catches up once for all shows after a reconnect, after a per-device delay', async () => {
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      await subscribeAndJoin(['s1', 's2']);
      vi.mocked(getAnnouncementsByShows).mockClear();

      for (const s of live.subs) s.onStatus?.('CHANNEL_ERROR');
      for (const s of live.subs) s.onStatus?.('SUBSCRIBED');
      await settle(REJOIN_JITTER_MS / 2 - 1);
      expect(getAnnouncementsByShows).not.toHaveBeenCalled();

      await settle(1 + BATCH_WINDOW_MS);
      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(1);
      expect(getAnnouncementsByShows).toHaveBeenCalledWith(['s1', 's2']);
      vi.mocked(Math.random).mockRestore();
    });

    it('retries a failed first read without any navigation', async () => {
      vi.mocked(getAnnouncementsByShows)
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValue([makeAnnouncement()]);
      await subscribeAndJoin(['show-1']);
      expect(store().error).toBe('Network error');

      await settle(RETRY_BASE_MS * 1.2 + BATCH_WINDOW_MS);

      expect(store().announcements).toHaveLength(1);
      expect(store().error).toBeNull();
    });

    it('applies only the newest re-read when responses arrive out of order', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([makeAnnouncement({ id: 'a' })]);
      await subscribeAndJoin(['show-1']);

      let releaseOld: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShows)
        .mockImplementationOnce(() => new Promise(resolve => (releaseOld = resolve)))
        .mockResolvedValueOnce([makeAnnouncement({ id: 'a' }), makeAnnouncement({ id: 'b' })]);
      sub().listener({ id: 'a', op: 'UPDATE' });
      await settle();
      sub().listener({ id: 'b', op: 'INSERT' });
      await settle();
      releaseOld([makeAnnouncement({ id: 'a' })]);
      await settle();

      expect(store().announcements).toHaveLength(2);
    });

    it('does not let a late failure of a left show overwrite newer state', async () => {
      let fail: (error: Error) => void = () => undefined;
      vi.mocked(getAnnouncementsByShows)
        .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
        .mockResolvedValue([makeAnnouncement({ id: 'b', show_id: 's2' })]);
      await subscribeAndJoin(['s1']);
      await subscribeAndJoin(['s2']);

      fail(new Error('late failure'));
      await settle(RETRY_MAX_MS);

      expect(store().error).toBeNull();
      expect(store().announcements.map(a => a.id)).toEqual(['b']);
      expect(getAnnouncementsByShows).toHaveBeenCalledTimes(2);
    });

    it("keeps the new show's rows when the left show's read answers late", async () => {
      let release: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShows)
        .mockImplementationOnce(() => new Promise(resolve => (release = resolve)))
        .mockResolvedValueOnce([makeAnnouncement({ id: 'b', show_id: 's2' })]);
      await subscribeAndJoin(['s1']);
      await subscribeAndJoin(['s2']);

      release([makeAnnouncement({ id: 'a', show_id: 's1' })]);
      await settle(0);

      expect(store().announcements.map(a => a.id)).toEqual(['b']);
      expect(live.subs.map(s => s.stop.mock.calls.length)).toEqual([1, 0]);
    });

    it('drops an expired announcement of a kept show when the shows change', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([
        makeAnnouncement({
          id: 'old',
          show_id: 's1',
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        }),
      ]);
      await subscribeAndJoin(['s1']);
      await settle(61_000);

      subscribe(['s1', 's2']);

      expect(store().announcements).toEqual([]);
      expect(store().unreadCount).toBe(0);
    });

    it('lets nothing from the previous account through', async () => {
      let release: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShows)
        .mockResolvedValueOnce([makeAnnouncement({ id: 'mine' })])
        .mockImplementationOnce(() => new Promise(resolve => (release = resolve)));
      await subscribeAndJoin(['show-1']);
      sub().listener({ id: 'mine', op: 'UPDATE' });
      await settle();

      subscribe(['show-1'], { userId: 'user-2', access: 'exhibitor' });
      expect(store().announcements).toEqual([]);
      expect(sub(0).stop).toHaveBeenCalled();
      release([makeAnnouncement({ id: 'mine' })]);
      await settle(0);

      expect(store().announcements).toEqual([]);
    });

    it('re-reads when the roles change, not when they only finish loading', async () => {
      subscribe(['show-1'], { userId: 'user-1', access: null });
      sub().onStatus?.('SUBSCRIBED');
      await settle();
      vi.mocked(getAnnouncementsByShows).mockClear();

      subscribe(['show-1']);
      await settle();
      expect(getAnnouncementsByShows).not.toHaveBeenCalled();

      subscribe(['show-1'], { userId: 'user-1', access: 'secretary' });
      await settle();
      expect(getAnnouncementsByShows).toHaveBeenCalledWith(['show-1']);
    });

    it('reads nothing for a show left before its read went out', async () => {
      subscribe(['show-1']);
      store().unsubscribe();
      await settle(JOIN_WAIT_MS + BATCH_WINDOW_MS);
      sub().listener({ id: 'ann-1', op: 'UPDATE' });
      await settle();

      expect(getAnnouncementsByShows).not.toHaveBeenCalled();
      expect(store().isLoading).toBe(false);
    });

    it('stops loading and drops the error of a show that was left', async () => {
      await subscribeAndJoin(['s1']);
      vi.mocked(getAnnouncementsByShows).mockRejectedValueOnce(new Error('Network error'));
      await subscribeAndJoin(['s1', 's2']);
      subscribe(['s1', 's3']);

      expect(store().error).toBeNull();
      expect(store().isLoading).toBe(true);
      subscribe(['s1']);
      expect(store().isLoading).toBe(false);
    });

    it('clears state when subscribing to no shows', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([makeAnnouncement()]);
      await subscribeAndJoin(['show-1']);

      subscribe([]);

      expect(store().announcements).toEqual([]);
      expect(store().unreadCount).toBe(0);
      expect(store().currentShowIds).toEqual([]);
    });
  });

  describe('createAnnouncement', () => {
    it('optimistically adds and then replaces with server data', async () => {
      const created = makeAnnouncement({ id: 'server-id', title: 'From Server' });
      vi.mocked(createQuery).mockResolvedValue(created);

      await useAnnouncementStore
        .getState()
        .createAnnouncement(
          { show_id: 'show-1', title: 'New', content: 'Body', priority: 'normal' },
          'user-1',
          'secretary',
          'Jane'
        );

      const state = useAnnouncementStore.getState();
      expect(state.announcements).toHaveLength(1);
      expect(state.announcements[0].id).toBe('server-id');
    });

    it('does not put a finished announcement into another show after a switch', async () => {
      let finish: (row: ShowAnnouncement) => void = () => undefined;
      vi.mocked(createQuery).mockImplementation(() => new Promise(resolve => (finish = resolve)));
      useAnnouncementStore.setState({ currentShowIds: ['show-1'] });

      const pending = useAnnouncementStore
        .getState()
        .createAnnouncement(
          { show_id: 'show-1', title: 'New', content: 'Body', priority: 'normal' },
          'user-1',
          'secretary',
          'Jane'
        );
      // The subscription moved to another show and cleared the temp row before the insert returned.
      useAnnouncementStore.setState({ currentShowIds: ['show-2'], announcements: [] });
      finish(makeAnnouncement({ id: 'server-id', show_id: 'show-1' }));
      await pending;

      expect(useAnnouncementStore.getState().announcements).toEqual([]);
    });

    it('rolls back on failure', async () => {
      vi.mocked(createQuery).mockRejectedValue(new Error('Insert failed'));

      await expect(
        useAnnouncementStore
          .getState()
          .createAnnouncement(
            { show_id: 'show-1', title: 'New', content: 'Body', priority: 'normal' },
            'user-1',
            'secretary',
            'Jane'
          )
      ).rejects.toThrow('Insert failed');

      expect(useAnnouncementStore.getState().announcements).toHaveLength(0);
    });
  });

  describe('deleteAnnouncement', () => {
    it('optimistically removes the announcement', async () => {
      const { deleteAnnouncement: deleteMock } = await import('@/services/database/announcements');
      vi.mocked(deleteMock).mockResolvedValue(undefined);
      useAnnouncementStore.setState({
        announcements: [makeAnnouncement()],
        unreadCount: 1,
      });

      await useAnnouncementStore.getState().deleteAnnouncement('ann-1');

      expect(useAnnouncementStore.getState().announcements).toHaveLength(0);
      expect(useAnnouncementStore.getState().unreadCount).toBe(0);
    });
  });

  describe('markRead', () => {
    it('marks a single announcement as read', async () => {
      useAnnouncementStore.setState({
        announcements: [makeAnnouncement({ is_read: false })],
        unreadCount: 1,
      });

      await useAnnouncementStore.getState().markRead('ann-1', 'user-1');

      const state = useAnnouncementStore.getState();
      expect(state.announcements[0].is_read).toBe(true);
      expect(state.unreadCount).toBe(0);
    });
  });

  describe('markAllRead', () => {
    it('marks all announcements as read', async () => {
      useAnnouncementStore.setState({
        announcements: [
          makeAnnouncement({ id: 'a1', is_read: false }),
          makeAnnouncement({ id: 'a2', is_read: false }),
        ],
        unreadCount: 2,
      });

      await useAnnouncementStore.getState().markAllRead('user-1');

      const state = useAnnouncementStore.getState();
      expect(state.announcements.every(a => a.is_read)).toBe(true);
      expect(state.unreadCount).toBe(0);
    });

    it('skips when no unread announcements', async () => {
      const { markAllAnnouncementsRead } = await import('@/services/database/announcements');
      useAnnouncementStore.setState({
        announcements: [makeAnnouncement({ is_read: true })],
        unreadCount: 0,
      });

      await useAnnouncementStore.getState().markAllRead('user-1');
      expect(markAllAnnouncementsRead).not.toHaveBeenCalled();
    });
  });

  describe('unsubscribe', () => {
    it('stops every signal subscription and forgets what was read', async () => {
      vi.mocked(getAnnouncementsByShows).mockResolvedValueOnce([makeAnnouncement()]);
      await subscribeAndJoin(['show-1']);

      store().unsubscribe();

      expect(sub().stop).toHaveBeenCalledTimes(1);
      expect(store().currentShowIds).toEqual([]);
      expect(store().announcements).toEqual([]);
    });
  });
});
