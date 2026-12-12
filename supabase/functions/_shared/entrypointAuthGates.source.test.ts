import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2954: caller-authorization gates that live in an edge function's
 * `index.ts` (which calls `Deno.serve` or `handle` at import time and so cannot
 * be imported by a unit test). The order of the gates is the contract, and
 * position in the source is the only place it is visible, the same approach as
 * `deliver-trial-packet/index.source.test.ts`.
 *
 * Every anchor is located with `at()`, which FAILS when the text is missing, so
 * a renamed variable breaks the test instead of silently comparing -1 < -1.
 */
const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8');

function at(source: string, needle: string, from = 0): number {
  const index = source.indexOf(needle, from);
  expect(index, `anchor not found: ${needle}`).toBeGreaterThanOrEqual(0);
  return index;
}

/** The source without whole-line comments, so prose about a bad pattern is not mistaken for it. */
const withoutComments = (source: string) => source.replace(/^\s*\/\/.*$/gm, '');

/** Asserts the anchors appear in this order, each after the one before. */
function inOrder(source: string, needles: string[]) {
  let previous = -1;
  for (const needle of needles) {
    const index = at(source, needle, previous + 1);
    expect(index, `out of order: ${needle}`).toBeGreaterThan(previous);
    previous = index;
  }
}

describe('send-push-notification: dual-mode caller gate', () => {
  const source = read('send-push-notification/index.ts');

  it('takes the in-handler gate (auth: none), so the gate below is the only one', () => {
    expect(source).toContain("auth: 'none'");
  });

  it('refuses no token, then a non-service caller, before any subscription is read', () => {
    inOrder(source, [
      "throw new HttpError(401, 'Unauthorized')",
      'timingSafeEqual(token, supabaseServiceKey)',
      'supabase.auth.getUser(token)',
      "throw new HttpError(401, 'Invalid token')",
      'user.id !== user_id',
      "throw new HttpError(403, 'Cannot send push to other users')",
      ".from('push_subscriptions')",
    ]);
  });

  it('compares the service key in constant time, never with === or !==', () => {
    const code = withoutComments(source);
    expect(code).not.toMatch(/token\s*[!=]==?\s*supabaseServiceKey/);
    expect(code).not.toMatch(/supabaseServiceKey\s*[!=]==?\s*token/);
    expect(code).toContain('timingSafeEqual(token, supabaseServiceKey)');
  });

  it('lets a user target only themselves: the target id is compared with the verified user', () => {
    // The id compared is the one from the verified token, never one from the body.
    expect(source).toMatch(/data:\s*\{\s*user\s*\}/);
    expect(source).toContain('user.id !== user_id');
    expect(source).not.toMatch(/user\.id\s*!==\s*body\./);
  });
});

describe('generate-trial-packet: server-to-server only', () => {
  const source = read('generate-trial-packet/index.ts');

  it('has no JWT path and no browser origin, and demands the packet cron secret first', () => {
    expect(source).toContain("auth: 'none'");
    expect(source).toMatch(
      /beforeBody:\s*req\s*=>\s*requireFunctionSecret\(req,\s*'PACKET_CRON_SECRET'\)/
    );
    expect(source).not.toMatch(/origins\s*:/);
    expect(source).not.toMatch(/auth:\s*'(user|jwt|required)'/);
  });

  it('generates packets only inside the handler that the secret check guards', () => {
    inOrder(source, ['beforeBody:', 'requireFunctionSecret(', 'generateTrialPackets(']);
  });
});

describe('ask-myk9show: account gate before quota, body and data', () => {
  const source = read('ask-myk9show/index.ts');

  it('refuses a missing header, an invalid token and an anonymous session before reading the body', () => {
    inOrder(source, [
      "jsonResponse({ error: 'Missing authorization header' }, 401)",
      'supabaseClient.auth.getUser()',
      "jsonResponse({ error: 'Unauthorized' }, 401)",
      'user.is_anonymous === true',
      "jsonResponse({ error: 'An account is required for AskQ' }, 403)",
      'await req.json()',
    ]);
  });

  it('builds the service client and reserves quota only after the caller is proven', () => {
    inOrder(source, [
      "jsonResponse({ error: 'An account is required for AskQ' }, 403)",
      'const serviceClient = createClient(',
      'reserveAskQQuery(supabaseClient, message)',
      ".from('chatbot_query_log')",
    ]);
  });

  it("authenticates with the caller's own header on the anon-key client, not the service key", () => {
    const clientStart = at(source, 'const supabaseClient = createClient(');
    const clientEnd = at(source, 'getUser()', clientStart);
    const block = source.slice(clientStart, clientEnd);
    expect(block).toContain("Deno.env.get('SUPABASE_ANON_KEY')");
    expect(block).toContain('Authorization: authHeader');
    expect(block).not.toContain('serviceRoleKey');
  });
});

describe('calendar-feed: the URL is the credential', () => {
  const source = read('calendar-feed/index.ts');

  it('only accepts a 64-hex token, and GET or HEAD', () => {
    expect(source).toContain('const TOKEN_PATTERN = /^[0-9a-f]{64}$/;');
    expect(source).toContain("req.method !== 'GET' && req.method !== 'HEAD'");
  });

  it('answers a malformed, unknown or revoked token with the same 404 before reading schedule data', () => {
    inOrder(source, [
      'if (!TOKEN_PATTERN.test(token)) return notFound();',
      'const supabase = createClient(supabaseUrl, serviceRoleKey)',
      ".from('calendar_feed_tokens')",
      'if (!tokenRow || tokenRow.revoked_at) return notFound();',
      ".from('shows')",
      ".from('entries')",
    ]);
    expect(source).toMatch(/Not found',\s*\{\s*status:\s*404/);
  });

  it('selects schedule columns only: no money, scores, standing or contact details', () => {
    const selects = [...source.matchAll(/\.select\(\s*'([^']*)'/g)].map(match => match[1]);
    // Known answer: tokens, shows, entries and people. A smaller count means the
    // extraction stopped seeing the queries, not that the feed got safer.
    expect(selects.length).toBeGreaterThanOrEqual(4);
    const forbidden =
      /fee|price|amount|paid|payment|refund|score|result|placement|qualif|email|phone|status|note/i;
    for (const columns of selects) {
      expect(columns, `feed select exposes a private column: ${columns}`).not.toMatch(forbidden);
    }
  });
});
