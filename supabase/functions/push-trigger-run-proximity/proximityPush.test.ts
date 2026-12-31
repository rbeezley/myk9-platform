// @vitest-environment node
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RING_ALERT_TTL_SECONDS } from '../_shared/ringAlertFreshness.ts';
import { createProximityPushPort } from './proximityPush.ts';
import type { ProximityRecipient } from './runProximity.ts';

const recipient = (authUserId: string, dogsAhead = 2): ProximityRecipient => ({
  authUserId,
  entryId: `entry-${authUserId}`,
  dogsAhead,
});
const context = { dogName: 'Rex', className: 'Novice', armband: 101 };

function fakeSupabase(rows: unknown[], error: { message: string } | null = null) {
  const reads: string[][] = [];
  const client = {
    from: () => ({
      select: () => ({
        in: (_column: string, ids: string[]) => {
          reads.push(ids);
          return Promise.resolve(error ? { data: null, error } : { data: rows, error: null });
        },
      }),
      delete: () => ({ in: () => Promise.resolve({ error: null }) }),
    }),
  };
  return { client: client as unknown as SupabaseClient, reads };
}

const row = (userId: string, device: string) => ({
  user_id: userId,
  endpoint: `https://fcm.googleapis.com/fcm/send/${userId}/${device}`,
  p256dh: 'k',
  auth: 'a',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('createProximityPushPort', () => {
  it('reads subscriptions once for all recipients and sends to every device', async () => {
    const { client, reads } = fakeSupabase([row('u1', 'a'), row('u1', 'b'), row('u2', 'a')]);
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const sendPush = createProximityPushPort({
      webpush,
      supabase: client,
      classId: 'class-1',
      showId: 'show-1',
      pushUserIds: ['u1', 'u2'],
    });

    await sendPush(recipient('u1', 0), context);
    await sendPush(recipient('u2', 3), context);

    expect(reads).toEqual([['u1', 'u2']]);
    expect(webpush.sendNotification).toHaveBeenCalledTimes(3);
    expect(webpush.sendNotification.mock.calls[0][2]).toMatchObject({
      TTL: RING_ALERT_TTL_SECONDS,
    });
    const [, body] = webpush.sendNotification.mock.calls[0];
    expect(JSON.parse(body)).toMatchObject({
      type: 'your_turn',
      actionUrl: '/at-show/show-1',
    });
    expect(JSON.parse(body).title).toContain("You're up!");
  });

  it('lands on My Shows when the entry carries no show', async () => {
    const { client } = fakeSupabase([row('u1', 'a')]);
    const webpush = { sendNotification: vi.fn().mockResolvedValue({}) };
    const sendPush = createProximityPushPort({
      webpush,
      supabase: client,
      classId: 'class-1',
      showId: null,
      pushUserIds: ['u1'],
    });

    await sendPush(recipient('u1'), context);

    const [, body] = webpush.sendNotification.mock.calls[0];
    expect(JSON.parse(body).actionUrl).toBe('/exhibitor/entries');
  });

  it('resolves without sending when the user has no subscription (counted as sent, as before)', async () => {
    const { client } = fakeSupabase([]);
    const webpush = { sendNotification: vi.fn() };
    const sendPush = createProximityPushPort({
      webpush,
      supabase: client,
      classId: 'class-1',
      showId: 'show-1',
      pushUserIds: ['u1'],
    });

    await expect(sendPush(recipient('u1'), context)).resolves.toBeUndefined();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });

  it('throws when every device rejects the push, but not when one still accepts it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client } = fakeSupabase([row('u1', 'a'), row('u1', 'b'), row('u2', 'a')]);
    const webpush = {
      sendNotification: vi.fn(async (s: { endpoint: string }) => {
        if (s.endpoint !== 'https://fcm.googleapis.com/fcm/send/u1/b')
          throw new Error('push service down');
      }),
    };
    const sendPush = createProximityPushPort({
      webpush,
      supabase: client,
      classId: 'class-1',
      showId: 'show-1',
      pushUserIds: ['u1', 'u2'],
    });

    await expect(sendPush(recipient('u1'), context)).resolves.toBeUndefined();
    await expect(sendPush(recipient('u2'), context)).rejects.toThrow('rejected on all 1');
  });

  it('turns a failed subscription read into a per-recipient failure instead of throwing early', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { client } = fakeSupabase([], { message: 'db down' });
    const webpush = { sendNotification: vi.fn() };

    const sendPush = createProximityPushPort({
      webpush,
      supabase: client,
      classId: 'class-1',
      showId: 'show-1',
      pushUserIds: ['u1'],
    });

    await expect(sendPush(recipient('u1'), context)).rejects.toThrow('lookup failed');
    expect(webpush.sendNotification).not.toHaveBeenCalled();
  });
});
