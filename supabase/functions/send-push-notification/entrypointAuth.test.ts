import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2954: who may push to whom. `index.ts` calls `handle()` at import, so the
 * test captures what it registers, then runs the REAL envelope
 * (`processRequest`) with the REAL handler body against a stub client.
 */
const sendGuardedNotification = vi.fn(async () => undefined);
const registered: { options?: unknown; fn?: unknown } = {};

vi.mock('npm:web-push@3.6.7', () => ({ default: { setVapidDetails: vi.fn() } }));
vi.mock('../_shared/pushSend.ts', () => ({
  sendGuardedNotification: (...args: unknown[]) => sendGuardedNotification(...(args as [])),
  endpointHostForLog: () => 'push.example',
}));
vi.mock('../_shared/http/handler.ts', async importOriginal => {
  const actual = await importOriginal<typeof import('../_shared/http/handler.ts')>();
  return {
    ...actual,
    handle: (options: unknown, fn: unknown) => {
      registered.options = options;
      registered.fn = fn;
    },
  };
});

const SERVICE_KEY = 'service-role-key-for-tests';
const ENV: Record<string, string> = {
  VAPID_PUBLIC_KEY: 'pub',
  VAPID_PRIVATE_KEY: 'priv',
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  SUPABASE_URL: 'https://example.supabase.co',
};

type Call = { table: string; filters: unknown[] };

function makeSupabase(
  options: {
    user?: { id: string } | null;
    authError?: boolean;
    acceptedToken?: string;
  } = {}
) {
  const calls: Call[] = [];
  const getUser = vi.fn(async (token?: string) => ({
    data: { user: token === (options.acceptedToken ?? 'session') ? (options.user ?? null) : null },
    error: options.authError ? { message: 'bad jwt' } : null,
  }));
  const supabase = {
    auth: { getUser },
    from: (table: string) => {
      const call: Call = { table, filters: [] };
      calls.push(call);
      const chain = {
        select: () => chain,
        delete: () => chain,
        eq: (...args: unknown[]) => {
          call.filters.push(args);
          return chain;
        },
        in: () => chain,
        then: (resolve: (value: unknown) => unknown) =>
          resolve({
            data: [{ endpoint: 'https://fcm.googleapis.com/x', p256dh: 'k', auth: 'a' }],
            error: null,
          }),
      };
      return chain;
    },
  };
  return { supabase, calls, getUser };
}

async function run(
  supabase: unknown,
  headers: Record<string, string>,
  body: Record<string, unknown>
): Promise<Response> {
  const { processRequest } = await import('../_shared/http/handler.ts');
  const request = new Request('https://example.com/fn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  return processRequest(request, registered.options as never, registered.fn as never, {
    getEnv: name => ENV[name],
    makeClient: () => supabase as never,
  });
}

// One module registry for the whole file: `HttpError` must be the same class in
// index.ts and the envelope, or `instanceof` fails and every refusal becomes a 500.
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => ENV[name] } });
  await import('./index.ts');
});

beforeEach(() => {
  sendGuardedNotification.mockClear();
});

const payload = { title: 'hi' };

describe('send-push-notification caller gate', () => {
  it('registers the in-handler gate (no envelope JWT)', () => {
    expect((registered.options as { auth: string }).auth).toBe('none');
  });

  it('refuses a request with no token before reading any subscription', async () => {
    const { supabase, calls } = makeSupabase();
    const response = await run(supabase, {}, { user_id: 'u1', payload });
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
    expect(sendGuardedNotification).not.toHaveBeenCalled();
  });

  it('refuses a token that is not a valid session', async () => {
    const { supabase, calls } = makeSupabase({ authError: true });
    const response = await run(
      supabase,
      { Authorization: 'Bearer nope' },
      { user_id: 'u1', payload }
    );
    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
    expect(sendGuardedNotification).not.toHaveBeenCalled();
  });

  it('refuses a signed-in user pushing to someone else, and reads and sends nothing', async () => {
    const { supabase, calls, getUser } = makeSupabase({ user: { id: 'u1' } });
    const response = await run(
      supabase,
      { Authorization: 'Bearer session' },
      { user_id: 'u2', payload }
    );
    expect(response.status).toBe(403);
    expect(getUser).toHaveBeenCalledWith('session');
    expect(calls).toHaveLength(0);
    expect(sendGuardedNotification).not.toHaveBeenCalled();
  });

  it('lets a signed-in user push to their own devices only', async () => {
    const { supabase, calls, getUser } = makeSupabase({ user: { id: 'u1' } });
    const response = await run(
      supabase,
      { Authorization: 'Bearer session' },
      { user_id: 'u1', payload }
    );
    expect(response.status).toBe(200);
    expect(getUser).toHaveBeenCalledWith('session');
    expect(calls[0]).toMatchObject({ table: 'push_subscriptions' });
    expect(calls[0].filters).toContainEqual(['user_id', 'u1']);
    expect(sendGuardedNotification).toHaveBeenCalledTimes(1);
  });

  it('lets the service key push to any user without a session lookup', async () => {
    const { supabase, calls, getUser } = makeSupabase();
    const response = await run(
      supabase,
      { Authorization: `Bearer ${SERVICE_KEY}` },
      { user_id: 'u9', payload }
    );
    expect(response.status).toBe(200);
    expect(getUser).not.toHaveBeenCalled();
    expect(calls[0].filters).toContainEqual(['user_id', 'u9']);
  });

  it('does not treat a near-miss of the service key as the service key', async () => {
    const { supabase, calls, getUser } = makeSupabase({
      user: { id: 'u1' },
      acceptedToken: `${SERVICE_KEY}x`,
    });
    const response = await run(
      supabase,
      { Authorization: `Bearer ${SERVICE_KEY}x` },
      { user_id: 'u2', payload }
    );
    expect(response.status).toBe(403);
    expect(getUser).toHaveBeenCalledWith(`${SERVICE_KEY}x`);
    expect(getUser).toHaveBeenCalledTimes(1);
    expect(calls).toHaveLength(0);
  });
});
