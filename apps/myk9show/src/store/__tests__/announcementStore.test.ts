import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useAnnouncementStore, forgetRecentAnnouncementReads } from '../announcementStore';
import type { ShowAnnouncement } from '@/types/announcement-types';

// Mock query functions
vi.mock('@/services/database/announcements', () => ({
  getAnnouncementsByShow: vi.fn(),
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

const { getAnnouncementsByShow, createAnnouncement: createQuery } =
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

describe('announcementStore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    live.subs.length = 0;
    forgetRecentAnnouncementReads();
    // Reset store state
    useAnnouncementStore.setState({
      announcements: [],
      unreadCount: 0,
      isLoading: false,
      error: null,
      currentShowIds: [],
      channels: [],
    });
  });

  describe('subscribe', () => {
    it('fetches announcements and listens on each show announcement topic', async () => {
      const ann = makeAnnouncement();
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([ann]);

      await useAnnouncementStore.getState().subscribe(['show-1']);

      const state = useAnnouncementStore.getState();
      expect(state.announcements).toHaveLength(1);
      expect(state.unreadCount).toBe(1);
      expect(state.currentShowIds).toEqual(['show-1']);
      expect(live.subs.map(sub => [sub.topic, sub.event])).toEqual([
        ['show:show-1:announcements', 'announcement_change'],
      ]);
    });

    it('re-reads the show and toasts a new urgent announcement on a signal', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValueOnce([makeAnnouncement()]);
      await useAnnouncementStore.getState().subscribe(['show-1']);

      const urgent = makeAnnouncement({ id: 'ann-2', priority: 'urgent', title: 'Ring change' });
      vi.mocked(getAnnouncementsByShow).mockResolvedValueOnce([urgent, makeAnnouncement()]);
      live.subs[0]?.listener({ id: 'ann-2', op: 'INSERT' });
      await vi.waitFor(() => expect(useAnnouncementStore.getState().announcements).toHaveLength(2));

      expect(getAnnouncementsByShow).toHaveBeenLastCalledWith('show-1');
      expect(useAnnouncementStore.getState().unreadCount).toBe(2);
      expect(live.addToast).toHaveBeenCalledTimes(1);
      expect(live.addToast).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'ann-ann-2', title: 'Ring change' })
      );
    });

    it('drops a deleted announcement and keeps local read state on a signal', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValueOnce([
        makeAnnouncement({ id: 'a', is_read: true }),
        makeAnnouncement({ id: 'b' }),
      ]);
      await useAnnouncementStore.getState().subscribe(['show-1']);

      // The server has not recorded the read yet; the device already knows it.
      vi.mocked(getAnnouncementsByShow).mockResolvedValueOnce([
        makeAnnouncement({ id: 'a', is_read: false }),
      ]);
      live.subs[0]?.listener({ id: 'b', op: 'DELETE' });
      await vi.waitFor(() => expect(useAnnouncementStore.getState().announcements).toHaveLength(1));

      const [only] = useAnnouncementStore.getState().announcements;
      expect(only?.id).toBe('a');
      expect(only?.is_read).toBe(true);
      expect(useAnnouncementStore.getState().unreadCount).toBe(0);
    });

    it('re-reads on every join, so a signal missed before the join is caught up', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([makeAnnouncement()]);
      await useAnnouncementStore.getState().subscribe(['show-1']);
      vi.mocked(getAnnouncementsByShow).mockClear();

      live.subs[0]?.onStatus?.('SUBSCRIBED');
      await vi.waitFor(() => expect(getAnnouncementsByShow).toHaveBeenCalledTimes(1));

      live.subs[0]?.onStatus?.('CLOSED');
      expect(getAnnouncementsByShow).toHaveBeenCalledTimes(1);
      live.subs[0]?.onStatus?.('SUBSCRIBED');
      await vi.waitFor(() => expect(getAnnouncementsByShow).toHaveBeenCalledTimes(2));
    });

    it('applies only the newest re-read when responses arrive out of order', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValueOnce([makeAnnouncement({ id: 'a' })]);
      await useAnnouncementStore.getState().subscribe(['show-1']);

      let releaseOld: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShow)
        .mockImplementationOnce(() => new Promise(resolve => (releaseOld = resolve)))
        .mockResolvedValueOnce([makeAnnouncement({ id: 'a' }), makeAnnouncement({ id: 'b' })]);
      live.subs[0]?.listener({ id: 'a', op: 'UPDATE' });
      live.subs[0]?.listener({ id: 'b', op: 'INSERT' });
      await vi.waitFor(() => expect(useAnnouncementStore.getState().announcements).toHaveLength(2));

      releaseOld([makeAnnouncement({ id: 'a' })]);
      await Promise.resolve();
      await Promise.resolve();

      expect(useAnnouncementStore.getState().announcements).toHaveLength(2);
    });

    it('stops loading when the show is left before the first read finishes', async () => {
      let release: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShow).mockImplementationOnce(
        () => new Promise(resolve => (release = resolve))
      );

      const pending = useAnnouncementStore.getState().subscribe(['show-1']);
      expect(useAnnouncementStore.getState().isLoading).toBe(true);
      useAnnouncementStore.getState().unsubscribe();
      release([makeAnnouncement()]);
      await pending;

      expect(useAnnouncementStore.getState().isLoading).toBe(false);
      expect(live.subs).toEqual([]);
    });

    it('does not let a superseded failed read overwrite newer state', async () => {
      let fail: (error: Error) => void = () => undefined;
      vi.mocked(getAnnouncementsByShow)
        .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject)))
        .mockResolvedValueOnce([makeAnnouncement({ id: 'b', show_id: 'show-2' })]);

      const first = useAnnouncementStore.getState().subscribe(['show-1']);
      await useAnnouncementStore.getState().subscribe(['show-2']);
      fail(new Error('late failure'));
      await first;

      expect(useAnnouncementStore.getState().error).toBeNull();
    });

    it('registers nothing for a subscribe that was superseded while its read was in flight', async () => {
      let releaseFirst: (rows: ShowAnnouncement[]) => void = () => undefined;
      vi.mocked(getAnnouncementsByShow)
        .mockImplementationOnce(() => new Promise(resolve => (releaseFirst = resolve)))
        .mockResolvedValueOnce([makeAnnouncement({ id: 'b', show_id: 'show-2' })]);

      const first = useAnnouncementStore.getState().subscribe(['show-1']);
      await useAnnouncementStore.getState().subscribe(['show-2']);
      releaseFirst([makeAnnouncement()]);
      await first;

      expect(live.subs.map(sub => sub.topic)).toEqual(['show:show-2:announcements']);
      expect(useAnnouncementStore.getState().announcements.map(a => a.id)).toEqual(['b']);
    });

    it('ignores a signal for a show it is no longer subscribed to', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([makeAnnouncement()]);
      await useAnnouncementStore.getState().subscribe(['show-1']);
      useAnnouncementStore.getState().unsubscribe();
      vi.mocked(getAnnouncementsByShow).mockClear();

      live.subs[0]?.listener({ id: 'ann-1', op: 'UPDATE' });

      expect(getAnnouncementsByShow).not.toHaveBeenCalled();
    });

    it('reuses a show read from moments ago when the show set grows, and reads fresh on a signal', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([makeAnnouncement()]);

      await useAnnouncementStore.getState().subscribe(['show-1']);
      await useAnnouncementStore.getState().subscribe(['show-1', 'show-2']);

      const reads = vi.mocked(getAnnouncementsByShow).mock.calls.map(call => call[0]);
      expect(reads).toEqual(['show-1', 'show-2']);

      live.subs[0]?.listener({});
      await vi.waitFor(() => expect(getAnnouncementsByShow).toHaveBeenCalledTimes(3));
    });

    it('does not reuse a failed read', async () => {
      vi.mocked(getAnnouncementsByShow).mockRejectedValueOnce(new Error('boom'));
      await useAnnouncementStore.getState().subscribe(['show-1']);
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([makeAnnouncement()]);
      useAnnouncementStore.getState().unsubscribe();

      await useAnnouncementStore.getState().subscribe(['show-1']);

      expect(getAnnouncementsByShow).toHaveBeenCalledTimes(2);
      expect(useAnnouncementStore.getState().announcements).toHaveLength(1);
    });

    it('skips if already subscribed to same shows', async () => {
      useAnnouncementStore.setState({ currentShowIds: ['show-1'] });
      await useAnnouncementStore.getState().subscribe(['show-1']);
      expect(getAnnouncementsByShow).not.toHaveBeenCalled();
    });

    it('clears state when subscribing to empty shows', async () => {
      useAnnouncementStore.setState({
        announcements: [makeAnnouncement()],
        unreadCount: 1,
        currentShowIds: ['show-1'],
      });

      await useAnnouncementStore.getState().subscribe([]);

      const state = useAnnouncementStore.getState();
      expect(state.announcements).toEqual([]);
      expect(state.unreadCount).toBe(0);
    });

    it('sets error on fetch failure', async () => {
      vi.mocked(getAnnouncementsByShow).mockRejectedValue(new Error('Network error'));

      await useAnnouncementStore.getState().subscribe(['show-1']);

      expect(useAnnouncementStore.getState().error).toBe('Network error');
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
    it('stops every signal subscription and clears show IDs', async () => {
      vi.mocked(getAnnouncementsByShow).mockResolvedValue([makeAnnouncement()]);
      await useAnnouncementStore.getState().subscribe(['show-1']);

      useAnnouncementStore.getState().unsubscribe();

      expect(live.subs[0]?.stop).toHaveBeenCalledTimes(1);
      expect(useAnnouncementStore.getState().currentShowIds).toEqual([]);
      expect(useAnnouncementStore.getState().channels).toEqual([]);
    });
  });
});
