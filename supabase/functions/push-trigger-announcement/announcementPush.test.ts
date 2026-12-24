import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  cappedEntriesTable,
  entry,
  person,
  simpleChain,
  type EntryRow,
} from '../send-targeted-message/capped-entries.testUtils.ts';

/**
 * MYK9-3453: an urgent announcement must reach every exhibitor. `index.ts` calls
 * `handle()` at import, so the test captures what it registers and runs the real
 * handler body against a stub client that enforces PostgREST's 1,000-row cap.
 * No push leaves the process: the send choke point is mocked.
 */
const sendGuardedNotification = vi.fn(async (..._args: unknown[]) => undefined);
const registered: { fn?: (context: unknown) => Promise<unknown> } = {};

vi.mock('npm:web-push@3.6.7', () => ({ default: { setVapidDetails: vi.fn() } }));
vi.mock('jsr:@supabase/functions-js/edge-runtime.d.ts', () => ({}));
vi.mock('../_shared/pushSend.ts', () => ({
  sendGuardedNotification: (...args: unknown[]) => sendGuardedNotification(...args),
  endpointHostForLog: () => 'push.example',
  isPushEndpointRefused: () => false,
}));
vi.mock('../_shared/http/handler.ts', () => ({
  handle: (_options: unknown, fn: (context: unknown) => Promise<unknown>) => {
    registered.fn = fn;
  },
}));

beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: () => 'test-value' } });
  await import('./index.ts');
});

beforeEach(() => {
  // Reset, not clear: a test's implementation must not leak into the next one.
  sendGuardedNotification.mockReset();
  sendGuardedNotification.mockResolvedValue(undefined);
});

/** An entry whose handler is also a signed-in account. */
function accountEntry(i: number, overrides: Partial<EntryRow> = {}): EntryRow {
  const owner = person(`p-${i}`, null, `user-${i}`);
  return entry(i, {
    entry_status: 'confirmed',
    handler_id: owner.id,
    dog: { owner, co_owner: null },
    handler: owner,
    ...overrides,
  });
}

function makeClient(rows: EntryRow[], options: { failOnRequest?: number } = {}) {
  const entries = cappedEntriesTable(rows, options);
  const from = (table: string) => {
    if (table === 'entries') return entries.query();
    if (table === 'user_roles') return cappedEntriesTable([]).query();
    let userIds: string[] = [];
    const subscriptions = simpleChain({});
    subscriptions.in.mockImplementation(((_column: string, ids: string[]) => {
      userIds = ids;
      // Every account has two devices (browser and installed app).
      return simpleChain({
        data: userIds.flatMap(id =>
          [id, `${id}-second-device`].map(device => ({
            user_id: id,
            endpoint: `https://push.example/${device}`,
            p256dh: 'key',
            auth: 'auth',
          }))
        ),
      });
    }) as never);
    return subscriptions;
  };
  return { supabase: { from }, entries };
}

function announce(supabase: unknown) {
  return registered.fn!({
    supabase,
    body: {
      type: 'INSERT',
      table: 'show_announcements',
      record: {
        id: 'ann-1',
        show_id: 'show-1',
        author_id: 'author',
        author_role: 'secretary',
        title: 'Ring 2 moved',
        content: 'Ring 2 now runs outdoors.',
        priority: 'urgent',
      },
    },
  });
}

const notified = () =>
  sendGuardedNotification.mock.calls.map(call => (call[1] as { endpoint: string }).endpoint);

describe('push-trigger-announcement audience', () => {
  it('reaches an exhibitor who appears only after row 1,000', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => accountEntry(i + 1));
    const { supabase } = makeClient(rows);

    await expect(announce(supabase)).resolves.toMatchObject({ sent: 1001 });

    expect(notified()).toContain('https://push.example/user-1001');
  });

  it('fails the call and sends nothing when a later page fails', async () => {
    const rows = Array.from({ length: 1001 }, (_, i) => accountEntry(i + 1));
    const { supabase } = makeClient(rows, { failOnRequest: 2 });

    await expect(announce(supabase)).rejects.toMatchObject({ status: 500 });

    expect(sendGuardedNotification).not.toHaveBeenCalled();
  });

  it('gives every send a socket timeout', async () => {
    const { supabase } = makeClient([accountEntry(1)]);

    await announce(supabase);

    expect(sendGuardedNotification).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.anything(),
      { timeout: 10_000 }
    );
  });

  it('sends at most 10 pushes at a time', async () => {
    let inFlight = 0;
    let peak = 0;
    sendGuardedNotification.mockImplementation(async () => {
      peak = Math.max(peak, ++inFlight);
      await new Promise(resolve => setTimeout(resolve, 1));
      inFlight--;
      return undefined;
    });
    const { supabase } = makeClient(Array.from({ length: 40 }, (_, i) => accountEntry(i + 1)));

    await announce(supabase);

    expect(peak).toBe(10);
  });

  it('sends one notification per account and skips withdrawn entries', async () => {
    const sameAccount = accountEntry(1);
    const { supabase } = makeClient([
      sameAccount,
      { ...sameAccount, id: 'e-second' },
      accountEntry(2, { entry_status: 'withdrawn' }),
    ]);

    await announce(supabase);

    expect(notified()).toEqual(['https://push.example/user-1']);
  });
});
