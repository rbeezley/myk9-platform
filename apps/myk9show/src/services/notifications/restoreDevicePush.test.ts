import { beforeEach, describe, expect, it, vi } from 'vitest';

/** One device and one server, so sign-out and sign-in run against the same state. */
const world = vi.hoisted(() => ({
  sessionUser: undefined as string | undefined,
  endpoint: undefined as string | undefined,
  rows: new Map<string, string>(),
  optedOut: new Set<string>(),
  issued: 0,
}));
const push = vi.hoisted(() => ({
  isPushSupported: vi.fn(),
  lookupExistingSubscription: vi.fn(),
  subscribeToPush: vi.fn(),
  unsubscribeFromPush: vi.fn(),
}));
const toast = vi.hoisted(() => ({ warning: vi.fn(), dismissById: vi.fn() }));
const store = vi.hoisted(() => ({ updatePreferences: vi.fn(), requestPermission: vi.fn() }));
const rpc = vi.hoisted(() => vi.fn());

vi.mock('@myk9/notifications', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/notifications')>()),
  ...push,
}));
vi.mock('@/lib/notifications', () => ({ notifications: toast }));
vi.mock('@/store/notificationStore', () => ({
  useNotificationStore: { getState: () => store },
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: world.sessionUser ? { user: { id: world.sessionUser } } : null },
      }),
    },
    rpc,
    from: (table: string) => {
      const filters: Record<string, string> = {};
      const query = {
        select: () => query,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return query;
        },
        maybeSingle: async () => {
          if (table === 'notification_preferences') {
            const off = world.optedOut.has(filters['auth_user_id'] ?? '');
            return { data: off ? { push_enabled: false } : null, error: null };
          }
          const owner = world.rows.get(filters['endpoint'] ?? '');
          return { data: owner === filters['user_id'] ? {} : null, error: null };
        },
      };
      return query;
    },
  },
}));

import { restoreDevicePush } from './restoreDevicePush';
import {
  PUSH_ACCOUNTS_STORAGE_KEY,
  hadPushOnThisDevice,
  rememberPushOnThisDevice,
} from './pushOnThisDevice';

const subscription = (endpoint: string) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } });

/** What sign-out and an expired session both leave: no row, no subscription. */
function signedOutThenInAs(userId: string) {
  world.rows.clear();
  world.endpoint = undefined;
  world.sessionUser = userId;
}

function permission(value: NotificationPermission) {
  vi.stubGlobal('Notification', { permission: value });
}

const turnedOn = () => expect(store.updatePreferences).toHaveBeenCalledWith({ pushEnabled: true });

describe('restoreDevicePush', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubEnv('VITE_VAPID_PUBLIC_KEY', 'test-vapid-key');
    permission('granted');
    Object.assign(world, { sessionUser: 'user-a', endpoint: undefined, issued: 0 });
    world.rows.clear();
    world.optedOut.clear();
    toast.warning.mockReset();
    toast.dismissById.mockReset();
    store.updatePreferences.mockReset();
    store.requestPermission.mockReset();
    push.isPushSupported.mockReturnValue(true);
    push.lookupExistingSubscription
      .mockReset()
      .mockImplementation(async () =>
        world.endpoint
          ? { status: 'subscribed', subscription: subscription(world.endpoint) }
          : { status: 'none' }
      );
    push.subscribeToPush.mockReset().mockImplementation(async () => {
      world.endpoint ??= `https://push.example.test/${++world.issued}`;
      return subscription(world.endpoint);
    });
    push.unsubscribeFromPush.mockReset().mockImplementation(async () => {
      world.endpoint = undefined;
      return true;
    });
    rpc.mockReset().mockImplementation(async (_name: string, args: { p_endpoint: string }) => {
      world.rows.set(args.p_endpoint, world.sessionUser ?? '');
      return { error: null };
    });
    return () => vi.unstubAllGlobals();
  });

  it('gives the same account its row back without a visit to Settings', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');

    await expect(restoreDevicePush('user-a')).resolves.toBe('settled');

    expect([...world.rows.values()]).toEqual(['user-a']);
    turnedOn();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('keeps only account ids on the device', () => {
    rememberPushOnThisDevice('user-a');
    rememberPushOnThisDevice('user-a');

    expect(localStorage.getItem(PUSH_ACCOUNTS_STORAGE_KEY)).toBe('["user-a"]');
  });

  it('does nothing for a different account', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-b');

    await restoreDevicePush('user-b');

    expect(push.subscribeToPush).not.toHaveBeenCalled();
    expect(world.rows.size).toBe(0);
    expect(hadPushOnThisDevice('user-b')).toBe(false);
  });

  it('records an account that already had push on, from its server row', async () => {
    world.endpoint = 'https://push.example.test/existing';
    world.rows.set(world.endpoint, 'user-a');

    await restoreDevicePush('user-a');

    expect(hadPushOnThisDevice('user-a')).toBe(true);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('does not claim again when the row is already there', async () => {
    rememberPushOnThisDevice('user-a');
    world.endpoint = 'https://push.example.test/existing';
    world.rows.set(world.endpoint, 'user-a');

    await restoreDevicePush('user-a');

    expect(rpc).not.toHaveBeenCalled();
    turnedOn();
  });

  it('leaves an account that turned push off for itself switched off', async () => {
    rememberPushOnThisDevice('user-a');
    world.optedOut.add('user-a');
    signedOutThenInAs('user-a');

    await restoreDevicePush('user-a');

    expect(push.subscribeToPush).not.toHaveBeenCalled();
    expect(toast.warning).not.toHaveBeenCalled();
  });

  it('says once that notifications are blocked, then stops', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    permission('denied');

    await restoreDevicePush('user-a');
    await restoreDevicePush('user-a');

    expect(toast.warning).toHaveBeenCalledTimes(1);
    expect(toast.warning.mock.calls[0]?.[1]?.action).toBeUndefined();
    expect(push.subscribeToPush).not.toHaveBeenCalled();
  });

  it('asks for a tap when the browser needs permission again', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    permission('default');
    store.requestPermission.mockImplementation(async () => permission('granted'));

    await restoreDevicePush('user-a');
    expect(push.subscribeToPush).not.toHaveBeenCalled();
    const action = toast.warning.mock.calls[0]?.[1]?.action;
    expect(action?.label).toBe('Turn alerts back on');

    action.onClick();

    await vi.waitFor(() => expect([...world.rows.values()]).toEqual(['user-a']));
  });

  it('offers the button when the browser refuses to subscribe without a tap', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    push.subscribeToPush.mockRejectedValueOnce(new Error('NotAllowedError'));

    await restoreDevicePush('user-a');

    expect(toast.warning.mock.calls[0]?.[1]?.action?.label).toBe('Turn alerts back on');
  });

  it('drops the new subscription if the account signs out while it is being made', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    push.subscribeToPush.mockImplementationOnce(async () => {
      world.sessionUser = undefined;
      world.endpoint = 'https://push.example.test/late';
      return subscription(world.endpoint);
    });
    vi.stubGlobal('navigator', {
      onLine: true,
      serviceWorker: { getRegistration: async () => ({ getNotifications: async () => [] }) },
    });

    await restoreDevicePush('user-a');

    expect(rpc).not.toHaveBeenCalled();
    expect(world.endpoint).toBeUndefined();
    expect(store.updatePreferences).not.toHaveBeenCalledWith({ pushEnabled: true });
  });

  it('asks for a tap once, not on every start', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    permission('default');

    await restoreDevicePush('user-a');
    await restoreDevicePush('user-a');

    expect(toast.warning).toHaveBeenCalledTimes(1);
  });

  it('tries again after a server failure, without using up the one message', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    rpc.mockResolvedValueOnce({ error: { message: 'network' } });

    await expect(restoreDevicePush('user-a')).resolves.toBe('retry');
    expect(toast.warning).not.toHaveBeenCalled();

    await expect(restoreDevicePush('user-a')).resolves.toBe('settled');
    expect([...world.rows.values()]).toEqual(['user-a']);
  });

  it('ignores a button left on screen after push was turned off for the account', async () => {
    rememberPushOnThisDevice('user-a');
    signedOutThenInAs('user-a');
    permission('default');
    store.requestPermission.mockImplementation(async () => permission('granted'));
    await restoreDevicePush('user-a');
    world.optedOut.add('user-a');
    store.updatePreferences.mockReset();

    toast.warning.mock.calls[0]?.[1]?.action.onClick();

    await vi.waitFor(() => expect(toast.dismissById).toHaveBeenCalled());
    expect(rpc).not.toHaveBeenCalled();
    expect(store.updatePreferences).not.toHaveBeenCalled();
  });

  it('waits for a slow service worker before deciding anything', async () => {
    world.endpoint = 'https://push.example.test/existing';
    world.rows.set(world.endpoint, 'user-a');
    push.lookupExistingSubscription.mockResolvedValueOnce({ status: 'unavailable' });
    vi.stubGlobal('navigator', { onLine: true, serviceWorker: { ready: Promise.resolve() } });

    await restoreDevicePush('user-a');

    expect(hadPushOnThisDevice('user-a')).toBe(true);
  });

  it('waits to be online', async () => {
    rememberPushOnThisDevice('user-a');
    vi.stubGlobal('navigator', { onLine: false });

    await expect(restoreDevicePush('user-a')).resolves.toBe('retry');
  });
});
