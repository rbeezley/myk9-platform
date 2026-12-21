import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useMessageStore } from '../messageStore';
import type { DbThread } from '../messageStore.types';
import type { LiveSignalStatus } from '@/features/show-live-sync/liveSignalChannel';

const live = vi.hoisted(() => ({
  subs: [] as Array<{ topic: string; onStatus?: ((status: LiveSignalStatus) => void) | undefined }>,
}));
vi.mock('@/features/show-live-sync/liveSignalChannel', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/show-live-sync/liveSignalChannel')>()),
  subscribeToLiveSignal: vi.fn(
    (
      topic: string,
      _event: string,
      _listener: unknown,
      onStatus?: (status: LiveSignalStatus) => void
    ) => {
      live.subs.push({ topic, onStatus });
      return vi.fn();
    }
  ),
}));

const db = vi.hoisted(() => ({
  threads: [] as DbThread[],
  threadReads: [] as string[][],
  failReads: 0,
  gate: undefined as Promise<void> | undefined,
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        in: (column: string, values: string[]) => {
          const rows =
            table === 'show_message_threads' && column === 'show_id'
              ? db.threads.filter(t => values.includes(t.show_id))
              : [];
          const query = {
            order: () => query,
            range: async () => {
              if (table === 'show_message_threads') {
                db.threadReads.push([...values]);
                await db.gate;
                if (db.failReads > 0) {
                  db.failReads -= 1;
                  return { data: null, error: new Error('down') };
                }
              }
              return { data: rows, error: null };
            },
            then: (done: (value: unknown) => unknown, fail?: (reason: unknown) => unknown) =>
              Promise.resolve({ data: [], error: null }).then(done, fail),
          };
          return query;
        },
      }),
    }),
  },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { error: vi.fn(), debug: vi.fn() } }));
vi.mock('@/store/toastStore', () => ({
  useToastStore: { getState: () => ({ addToast: vi.fn() }) },
}));

const stamp = '2026-12-18T10:00:00.000Z';
const threadFor = (showId: string): DbThread => ({
  id: `thread-${showId}`,
  show_id: showId,
  participant_id: 'participant',
  last_message_at: stamp,
  created_at: stamp,
});

describe('message membership changes (MYK9-3221 review)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // No reconnect spread (MYK9-3340), so a rejoin recovers inside `settle`.
    vi.spyOn(Math, 'random').mockReturnValue(0);
    useMessageStore.getState().reset();
    useMessageStore.getState().setCurrentUserId('me');
    live.subs.length = 0;
    db.threads = ['a', 'b', 'c'].map(threadFor);
    db.threadReads = [];
    db.failReads = 0;
    db.gate = undefined;
  });
  afterEach(() => {
    useMessageStore.getState().reset();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('joins staff topics for shows added while the first read is in flight', async () => {
    let release!: () => void;
    db.gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const store = useMessageStore.getState();
    store.setStaffShowIds(['a']);
    const first = store.subscribe(['a']);
    // More managed shows arrive while the first read is still running.
    useMessageStore.getState().setStaffShowIds(['a', 'b', 'c']);
    const second = useMessageStore.getState().subscribe(['a', 'b', 'c']);
    release();
    await Promise.all([first, second]);

    expect(live.subs.map(s => s.topic).sort()).toEqual(
      [
        'show:a:message-staff',
        'show:b:message-staff',
        'show:c:message-staff',
        'user:me:messages',
      ].sort()
    );
  });

  it('re-reads a failed show on retry instead of clearing the error without a read', async () => {
    await useMessageStore.getState().subscribe(['a']);
    db.threadReads = [];
    db.failReads = 1;
    useMessageStore.setState({ error: null });
    // A failed live recovery read marks the show unread and records the load error.
    const staff = live.subs.find(s => s.topic === 'show:a:message-staff');
    useMessageStore.getState().setStaffShowIds(['a']);
    const user = live.subs.find(s => s.topic === 'user:me:messages');
    user?.onStatus?.('CLOSED');
    user?.onStatus?.('SUBSCRIBED');
    await vi.advanceTimersByTimeAsync(400);
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
    void staff;

    db.threadReads = [];
    await useMessageStore.getState().subscribe(['a']);

    expect(db.threadReads).toEqual([['a']]);
    expect(useMessageStore.getState().error).toBeNull();
  });

  it('re-reads a show that was dropped mid-read and added back later', async () => {
    let release!: () => void;
    db.gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const first = useMessageStore.getState().subscribe(['a', 'b']);
    const second = useMessageStore.getState().subscribe(['a']);
    release();
    await Promise.all([first, second]);
    db.gate = undefined;
    db.threadReads = [];

    await useMessageStore.getState().subscribe(['a', 'b']);

    expect(db.threadReads).toEqual([['b']]);
    expect(
      useMessageStore
        .getState()
        .threads.map(t => t.show_id)
        .sort()
    ).toEqual(['a', 'b']);
  });

  it('keeps the open /messages show subscribed when the app-level scope leaves it out', async () => {
    await useMessageStore.getState().subscribe(['a']);
    db.threadReads = [];

    useMessageStore.getState().setRouteShowId('c');
    await vi.waitFor(() => expect(db.threadReads).toEqual([['c']]));
    expect(useMessageStore.getState().currentShowIds).toEqual(['a', 'c']);

    // The app-level hook re-subscribes with its own scope: the route show stays, with no re-read.
    db.threadReads = [];
    await useMessageStore.getState().subscribe(['a']);
    expect(useMessageStore.getState().currentShowIds).toEqual(['a', 'c']);
    expect(db.threadReads).toEqual([]);

    // Leaving the page drops it at the next app-level membership change.
    useMessageStore.getState().setRouteShowId(null);
    await useMessageStore.getState().subscribe(['a', 'b']);
    expect(useMessageStore.getState().currentShowIds).toEqual(['a', 'b']);
  });

  it('reads a cold route show once, on the screen lane, with no other show scope', async () => {
    await useMessageStore.getState().setRouteShowId('c');

    expect(db.threadReads).toEqual([['c']]);
    expect(useMessageStore.getState().currentShowIds).toEqual(['c']);
    expect(useMessageStore.getState().isLoading).toBe(false);
    expect(live.subs.some(sub => sub.topic.includes('me'))).toBe(true);
  });

  it('adds no read for a route show the page already read, even on a cold first subscription', async () => {
    await useMessageStore.getState().setRouteShowId('c', true);

    expect(db.threadReads).toEqual([]);
    expect(useMessageStore.getState().currentShowIds).toEqual(['c']);
    expect(useMessageStore.getState().isLoading).toBe(false);
  });

  it.each([[['a']], [['a', 'c']]])(
    're-reads the open route show on retry after a failed live read (scope %j)',
    async scope => {
      await useMessageStore.getState().subscribe(scope);
      await useMessageStore.getState().setRouteShowId('c', true);
      db.threadReads = [];
      db.failReads = 1;
      useMessageStore.setState({ error: null });
      const user = live.subs.find(s => s.topic === 'user:me:messages');
      user?.onStatus?.('CLOSED');
      user?.onStatus?.('SUBSCRIBED');
      await vi.advanceTimersByTimeAsync(400);
      expect(useMessageStore.getState().error).toBe('Failed to load message threads');

      db.threadReads = [];
      await useMessageStore.getState().subscribe(['a']);

      expect(db.threadReads.flat()).toContain('c');
      expect(useMessageStore.getState().error).toBeNull();
    }
  );

  it('lets only the newest membership change settle the error', async () => {
    let release!: () => void;
    db.gate = new Promise<void>(resolve => {
      release = resolve;
    });
    db.failReads = 1;
    await vi.advanceTimersByTimeAsync(0);
    const first = useMessageStore.getState().subscribe(['a']);
    const second = useMessageStore.getState().subscribe(['b']);
    release();
    await Promise.all([first, second]);

    // The dropped show's failed read must not leave an error on the newest, successful read.
    expect(useMessageStore.getState().error).toBeNull();
    expect(useMessageStore.getState().isLoading).toBe(false);
  });

  it('recovers only the show whose staff topic rejoined, and keeps another show failure', async () => {
    useMessageStore.getState().setStaffShowIds(['a', 'b']);
    await useMessageStore.getState().subscribe(['a', 'b']);
    await vi.advanceTimersByTimeAsync(400);
    db.threadReads = [];
    useMessageStore.setState({ error: 'Failed to load message threads' });

    const staffA = live.subs.find(s => s.topic === 'show:a:message-staff');
    staffA?.onStatus?.('CLOSED');
    staffA?.onStatus?.('SUBSCRIBED');
    await vi.advanceTimersByTimeAsync(400);

    expect(db.threadReads).toEqual([['a']]);
    // Only one of two shows was re-read, so another show's failed read is still pending retry.
    expect(useMessageStore.getState().error).toBe('Failed to load message threads');
  });

  it('rebuilds a dead channel on retry even when a read error hides the channel error', async () => {
    await useMessageStore.getState().subscribe(['a']);
    const user = live.subs.find(s => s.topic === 'user:me:messages');
    user?.onStatus?.('CHANNEL_ERROR');
    // The read failure replaced the channel error, so the retry path sees only a load error.
    useMessageStore.setState({ error: 'Failed to load message threads' });
    live.subs.length = 0;

    await useMessageStore.getState().subscribe(['a']);

    expect(live.subs.map(s => s.topic)).toContain('user:me:messages');
    expect(useMessageStore.getState().error).toBeNull();
  });

  it('joins staff topics set while a same-membership read was running', async () => {
    let release!: () => void;
    db.gate = new Promise<void>(resolve => {
      release = resolve;
    });
    const first = useMessageStore.getState().subscribe(['a']);
    // Staff shows arrive mid-read; the repeat subscribe for the same shows returns the pending read.
    useMessageStore.getState().setStaffShowIds(['a']);
    const second = useMessageStore.getState().subscribe(['a']);
    release();
    await Promise.all([first, second]);

    expect(live.subs.map(s => s.topic)).toContain('show:a:message-staff');
  });
});
