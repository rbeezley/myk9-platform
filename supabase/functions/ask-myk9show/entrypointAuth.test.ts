import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2954: who may spend AskQ quota. Runs the REAL Deno.serve handler: no
 * header, a bad session and an anonymous session are refused before any service
 * client is built or any quota is reserved.
 */
let handler: ((req: Request) => Promise<Response>) | undefined;
const createClient = vi.fn();
const reserveAskQQuery = vi.fn();
const getUser = vi.fn();

vi.mock('https://esm.sh/@supabase/supabase-js@2', () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));
vi.mock('../_shared/askq/askqRateLimit.ts', () => ({
  reserveAskQQuery: (...args: unknown[]) => reserveAskQQuery(...args),
}));

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-key',
  ANTHROPIC_API_KEY: 'sk-test',
};

const SERVICE_CHAIN = {
  select: () => SERVICE_CHAIN,
  eq: () => SERVICE_CHAIN,
  single: async () => ({ data: null }),
  update: () => SERVICE_CHAIN,
};

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: { get: (name: string) => ENV[name] },
    serve: (fn: (req: Request) => Promise<Response>) => {
      handler = fn;
    },
  });
  await import('./index.ts');
});

beforeEach(() => {
  createClient.mockReset();
  reserveAskQQuery.mockReset();
  getUser.mockReset();
  reserveAskQQuery.mockResolvedValue({
    status: 'limited',
    remaining: 0,
    limit: 5,
    resetsAt: 'later',
  });
  createClient.mockImplementation((_url: string, key: string) =>
    key === ENV.SUPABASE_SERVICE_ROLE_KEY ? { from: () => SERVICE_CHAIN } : { auth: { getUser } }
  );
});

const post = (headers: Record<string, string> = {}, body: unknown = { message: 'hello' }) =>
  postRaw(headers, JSON.stringify(body));

const postRaw = (headers: Record<string, string>, raw: string) =>
  handler!(
    new Request('https://example.com/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: raw,
    })
  );

const serviceClientBuilt = () =>
  createClient.mock.calls.some(call => call[1] === ENV.SUPABASE_SERVICE_ROLE_KEY);

describe('ask-myk9show caller gate', () => {
  it('registered a handler', () => {
    expect(handler).toBeTypeOf('function');
  });

  it('refuses non-POST methods', async () => {
    const response = await handler!(new Request('https://example.com/ask', { method: 'GET' }));
    expect(response.status).toBe(405);
    expect(createClient).not.toHaveBeenCalled();
  });

  it('refuses a request with no Authorization header and builds no client', async () => {
    const response = await post();
    expect(response.status).toBe(401);
    expect(createClient).not.toHaveBeenCalled();
    expect(reserveAskQQuery).not.toHaveBeenCalled();
  });

  it('checks the caller before it parses the body: malformed JSON from a stranger is 401, not 400', async () => {
    const noHeader = await postRaw({}, '{not json');
    expect(noHeader.status).toBe(401);

    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    const badSession = await postRaw({ Authorization: 'Bearer nope' }, '{not json');
    expect(badSession.status).toBe(401);

    getUser.mockResolvedValue({ data: { user: { id: 'a', is_anonymous: true } }, error: null });
    const anonymous = await postRaw({ Authorization: 'Bearer anon' }, '{not json');
    expect(anonymous.status).toBe(403);
  });

  it('refuses a session that does not resolve to a user', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'bad jwt' } });
    const response = await post({ Authorization: 'Bearer nope' });
    expect(response.status).toBe(401);
    expect(serviceClientBuilt()).toBe(false);
    expect(reserveAskQQuery).not.toHaveBeenCalled();
  });

  it('refuses an anonymous session before the service client or quota', async () => {
    getUser.mockResolvedValue({
      data: { user: { id: 'anon-1', is_anonymous: true } },
      error: null,
    });
    const response = await post({ Authorization: 'Bearer anon' });
    expect(response.status).toBe(403);
    expect(serviceClientBuilt()).toBe(false);
    expect(reserveAskQQuery).not.toHaveBeenCalled();
  });

  it('builds the first client with the caller header and the anon key, not the service key', async () => {
    getUser.mockResolvedValue({ data: { user: null }, error: { message: 'x' } });
    await post({ Authorization: 'Bearer abc' });
    const [, key, options] = createClient.mock.calls[0];
    expect(key).toBe(ENV.SUPABASE_ANON_KEY);
    expect(options).toEqual({ global: { headers: { Authorization: 'Bearer abc' } } });
  });

  it('lets a registered user through to the quota, reserved on the caller-scoped client', async () => {
    getUser.mockResolvedValue({ data: { user: { id: 'u1', is_anonymous: false } }, error: null });
    const response = await post({ Authorization: 'Bearer good' });
    expect(response.status).toBe(429);
    expect(reserveAskQQuery).toHaveBeenCalledTimes(1);
    const callerClient = createClient.mock.results[0].value;
    expect(reserveAskQQuery.mock.calls[0][0]).toBe(callerClient);
  });
});
