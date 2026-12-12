import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * MYK9-2954: `generate-trial-packet` is server-to-server. The packet cron secret
 * is the only way in; the handler body must not run without it, and the envelope
 * must advertise no browser origin.
 */
const generateTrialPackets = vi.fn(async () => ({ generated: 0 }));
const registered: { options?: unknown; fn?: unknown } = {};

vi.mock('npm:jspdf@4.2.1', () => ({ jsPDF: class {} }));
vi.mock('npm:pdf-lib@1.17.1', () => ({ PDFDocument: {}, StandardFonts: {}, rgb: () => ({}) }));
vi.mock('../_shared/trialPacket/renderer/judgePacketDay.ts', () => ({
  buildTrialDayPacketPdf: vi.fn(),
}));
vi.mock('./packetGeneration.ts', () => ({
  generateTrialPackets: (...args: unknown[]) => generateTrialPackets(...(args as [])),
  validateGenerateRequest: (body: unknown) => body,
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

const SECRET = 'packet-cron-secret-for-tests';
const ENV: Record<string, string> = {
  PACKET_CRON_SECRET: SECRET,
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
};

// requireFunctionSecret reads the Deno global, so it must follow the per-call env.
let currentEnv: Record<string, string | undefined> = ENV;

async function run(
  headers: Record<string, string>,
  env: Record<string, string | undefined> = ENV,
  rawBody: string = JSON.stringify({ showId: 'show-1' })
): Promise<Response> {
  currentEnv = env;
  const { processRequest } = await import('../_shared/http/handler.ts');
  const request = new Request('https://example.com/fn', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://myk9show.com', ...headers },
    body: rawBody,
  });
  return processRequest(request, registered.options as never, registered.fn as never, {
    getEnv: name => env[name],
    makeClient: () => ({}) as never,
  });
}

// One module registry for the whole file, so `HttpError` is the same class in
// index.ts and the envelope (`instanceof`).
beforeAll(async () => {
  vi.stubGlobal('Deno', { env: { get: (name: string) => currentEnv[name] } });
  await import('./index.ts');
});

beforeEach(() => {
  generateTrialPackets.mockClear();
});

describe('generate-trial-packet caller gate', () => {
  it('has no JWT path and advertises no browser origin', () => {
    const options = registered.options as { auth: string; origins?: unknown };
    expect(options.auth).toBe('none');
    expect(options.origins).toBeUndefined();
  });

  it('refuses a request with no secret and generates nothing', async () => {
    const response = await run({});
    expect(response.status).toBe(401);
    expect(generateTrialPackets).not.toHaveBeenCalled();
  });

  it('refuses a wrong secret and a user-style bearer, and generates nothing', async () => {
    for (const authorization of [`Bearer ${SECRET}x`, 'Bearer a-user-jwt', SECRET]) {
      const response = await run({ Authorization: authorization });
      expect(response.status).toBe(401);
    }
    expect(generateTrialPackets).not.toHaveBeenCalled();
  });

  it('checks the secret before it parses the body: malformed JSON without it is 401, not 400', async () => {
    const response = await run({}, ENV, '{not json');
    expect(response.status).toBe(401);
    const wrong = await run({ Authorization: 'Bearer wrong' }, ENV, '{not json');
    expect(wrong.status).toBe(401);
    expect(generateTrialPackets).not.toHaveBeenCalled();
  });

  it('fails closed with 503 when the secret is not configured, even for a matching-looking header', async () => {
    const response = await run(
      { Authorization: 'Bearer ' },
      { ...ENV, PACKET_CRON_SECRET: undefined }
    );
    expect(response.status).toBe(503);
    expect(generateTrialPackets).not.toHaveBeenCalled();
  });

  it('runs the generator for the correct secret, with no CORS headers on the answer', async () => {
    const response = await run({ Authorization: `Bearer ${SECRET}` });
    expect(response.status).toBe(200);
    expect(generateTrialPackets).toHaveBeenCalledTimes(1);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});
