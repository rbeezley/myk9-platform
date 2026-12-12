import { describe, expect, it } from 'vitest';
import { scrubDeep, scrubStoredErrorReports, scrubUrl, scrubUrlsInText } from './scrubUrl';

describe('scrubUrl', () => {
  it('keeps origin and path for absolute URLs and drops query, fragment and credentials', () => {
    expect(scrubUrl('https://user:pw@example.com/a/b?token=SECRET#SECRET2')).toBe(
      'https://example.com/a/b'
    );
  });

  it('handles relative URLs', () => {
    expect(scrubUrl('/rest/v1/entries?select=*&token=SECRET')).toBe('/rest/v1/entries');
    expect(scrubUrl('rest/v1/x?a=SECRET#frag')).toBe('rest/v1/x');
    expect(scrubUrl('?code=SECRET')).toBe('');
  });

  it('keeps uuids and short ids, masks long opaque path segments', () => {
    const uuid = '123e4567-e89b-12d3-a456-426614174000';
    expect(scrubUrl(`/shows/${uuid}/entries`)).toBe(`/shows/${uuid}/entries`);
    expect(scrubUrl(`/invite/${'a1B2'.repeat(10)}`)).toBe('/invite/[redacted]');
  });

  it('redacts data URLs', () => {
    expect(scrubUrl('data:text/plain;base64,SECRET')).toBe('data:[redacted]');
  });
});

describe('scrubUrlsInText', () => {
  it('cleans URLs in messages (query URLs lose their line positions by design)', () => {
    const text =
      'at f (https://example.com/assets/app.js?v=SECRET:10:5) Failed https://x.test/a?t=SECRET';
    const out = scrubUrlsInText(text);
    expect(out).toBe('at f (https://example.com/assets/app.js) Failed https://x.test/a');
  });

  it('keeps the port of a bare origin', () => {
    expect(scrubUrlsInText('http://localhost:5173')).toBe('http://localhost:5173/');
  });
});

describe('scrubUrlsInText edge cases', () => {
  it('does not append secret-looking :digits from a query or fragment', () => {
    expect(scrubUrlsInText('Failed https://a.test/auth?otp=abc:482910')).toBe(
      'Failed https://a.test/auth'
    );
    expect(scrubUrlsInText('x https://a.test/auth?next=http://localhost:5173')).toBe(
      'x https://a.test/auth'
    );
  });

  it('redacts a token segment on a queryless stack frame and keeps line:col', () => {
    const token = 'a1B2'.repeat(10);
    expect(scrubUrlsInText(`at https://a.test/invite/${token}:10:5`)).toBe(
      'at https://a.test/invite/[redacted]:10:5'
    );
  });

  it('redacts blob URLs instead of corrupting them', () => {
    expect(scrubUrl('blob:https://a.test/123e4567-e89b-12d3-a456-426614174000')).toBe(
      'blob:[redacted]'
    );
    expect(scrubUrlsInText('fetch blob:https://a.test/abc?x=SECRET failed')).toBe(
      'fetch blob:[redacted] failed'
    );
  });
});

describe('scrubDeep', () => {
  it('keeps Dates and repeated (non-cyclic) references', () => {
    const shared = { n: 1 };
    const when = new Date('2026-01-02T03:04:05Z');
    const out = scrubDeep({ when, a: shared, b: shared });
    expect(out.when).toBe(when);
    expect(out.b).toEqual({ n: 1 });
  });

  it('scrubs url-named keys and nested strings, keeps other fields', () => {
    const out = scrubDeep({
      status: 404,
      method: 'GET',
      errorId: 'error-1',
      requestUrl: '/x?token=SECRET',
      a: { b: [{ href: 'https://e.test/p#SECRET', note: 'ok https://e.test/q?z=SECRET' }] },
    });
    expect(JSON.stringify(out)).not.toContain('SECRET');
    expect(out).toMatchObject({ status: 404, method: 'GET', errorId: 'error-1', requestUrl: '/x' });
  });

  it('drops referrer fields at any depth, inside arrays too (MYK9-2949)', () => {
    expect(
      scrubDeep({
        referrer: 'https://mail.test/o',
        a: [{ referer: 'x', ok: 1 }],
        b: { Referrer: 'y' },
      })
    ).toEqual({ a: [{ ok: 1 }], b: {} });
  });

  it('scrubs a bare path with a query under any key, keeps plain text (MYK9-2949)', () => {
    const out = scrubDeep({
      target: '/auth/callback?token_hash=SECRET&type=recovery',
      redirectTo: '/reset-password#access_token=SECRET',
      page: 'home',
      title: 'Ready to check in?',
    });
    expect(out).toEqual({
      target: '/auth/callback',
      redirectTo: '/reset-password',
      page: 'home',
      title: 'Ready to check in?',
    });
  });

  it('survives cycles', () => {
    const a: Record<string, unknown> = { url: '/p?x=SECRET' };
    a.self = a;
    expect(() => scrubDeep(a)).not.toThrow();
  });
});

describe('scrubStoredErrorReports', () => {
  const makeStorage = (data: Record<string, string>) => ({
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
  });

  it('scrubs urls in both keys, keeps the entries', () => {
    const storage = makeStorage({
      errorBoundaryLogs: JSON.stringify([
        { message: 'boom', errorId: 'e1', url: 'https://a.test/x?token=SECRET#SECRET' },
      ]),
      myk9show_logs: JSON.stringify([
        { message: 'net', metadata: { requestUrl: '/rest?apikey=SECRET', statusCode: 500 } },
      ]),
    });
    scrubStoredErrorReports(storage);
    expect(JSON.stringify(storage.data)).not.toContain('SECRET');
    expect(JSON.parse(storage.data.errorBoundaryLogs!)).toEqual([
      { message: 'boom', errorId: 'e1', url: 'https://a.test/x' },
    ]);
    expect(JSON.parse(storage.data.myk9show_logs!)[0].metadata.statusCode).toBe(500);
  });

  it('ignores missing or corrupt values', () => {
    const storage = makeStorage({ errorBoundaryLogs: '{not json' });
    expect(() => scrubStoredErrorReports(storage)).not.toThrow();
    expect(storage.data.errorBoundaryLogs).toBe('{not json');
  });
});
