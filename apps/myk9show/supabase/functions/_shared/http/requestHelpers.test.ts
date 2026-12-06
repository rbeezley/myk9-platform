// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

import { corsResponse, readJsonBody } from './requestHelpers';
import { secretMatches } from './secretMatches';

const CORS = { 'Access-Control-Allow-Origin': 'https://myk9show.com' };
const post = (body: string) => new Request('https://example.test/fn', { method: 'POST', body });

describe('corsResponse', () => {
  it('serialises JSON with CORS headers', async () => {
    const res = corsResponse(CORS, { ok: true }, 201);
    expect(res.status).toBe(201);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://myk9show.com');
    expect(res.headers.get('Content-Type')).toBe('application/json');
    expect(await res.json()).toEqual({ ok: true });
  });

  it('sends no body on 204', async () => {
    const res = corsResponse(CORS, null, 204);
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});

describe('readJsonBody', () => {
  it('returns the parsed object', async () => {
    const result = await readJsonBody<{ a: number }>(post('{"a":1}'), CORS);
    expect(result).toEqual({ ok: true, body: { a: 1 } });
  });

  it.each(['{not json', '', 'null', '"text"', '42'])(
    'answers 400 Invalid JSON body for %j',
    async raw => {
      const result = await readJsonBody(post(raw), CORS);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.response.status).toBe(400);
      expect(result.response.headers.get('Access-Control-Allow-Origin')).toBe(
        'https://myk9show.com'
      );
      expect(await result.response.json()).toEqual({ error: 'Invalid JSON body' });
    }
  );
});

describe('secretMatches', () => {
  it('matches the same secret', async () => {
    expect(await secretMatches('s3cret', 's3cret')).toBe(true);
  });

  it.each([
    ['wrong', 's3cret'],
    [null, 's3cret'],
    ['', 's3cret'],
    ['s3cret', undefined],
    ['s3cret', ''],
    ['undefined', undefined],
  ])('rejects %j against %j', async (provided, expected) => {
    expect(await secretMatches(provided, expected)).toBe(false);
  });
});

describe('secretMatches comparison method', () => {
  it('hashes both the provided and the configured secret with SHA-256', async () => {
    const digest = vi.spyOn(crypto.subtle, 'digest');
    try {
      await secretMatches('provided-value', 'configured-value');
      const hashed = digest.mock.calls.map(([algorithm, data]) => [
        algorithm,
        new TextDecoder().decode(data as BufferSource),
      ]);
      expect(hashed).toEqual([
        ['SHA-256', 'provided-value'],
        ['SHA-256', 'configured-value'],
      ]);
    } finally {
      digest.mockRestore();
    }
  });
});
