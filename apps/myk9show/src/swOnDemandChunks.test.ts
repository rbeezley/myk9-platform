import { describe, it, expect, vi } from 'vitest';
import {
  ON_DEMAND_CHUNK_UNAVAILABLE,
  assertChunkResponse,
  isOnDemandChunkUrl,
  splitManifest,
  cacheableChunkResponse,
  isScriptChunkRequest,
  notifyChunkUnavailable,
} from './swOnDemandChunks';

const url = (path: string) => new URL(path, 'https://myk9show.com');

describe('isScriptChunkRequest', () => {
  it('matches a built script chunk on this origin', () => {
    expect(
      isScriptChunkRequest(url('/assets/scripts/react-pdf.browser-abc12345.js'), true, 'script')
    ).toBe(true);
  });

  it('ignores other origins, other destinations and other paths', () => {
    expect(isScriptChunkRequest(url('/assets/scripts/x-abc12345.js'), false, 'script')).toBe(false);
    expect(isScriptChunkRequest(url('/assets/scripts/x-abc12345.js'), true, 'fetch')).toBe(false);
    expect(isScriptChunkRequest(url('/assets/pdf/form.pdf'), true, 'script')).toBe(false);
    expect(isScriptChunkRequest(url('/assets/scripts/sub/x.js'), true, 'script')).toBe(false);
  });
});

describe('cacheableChunkResponse', () => {
  const reply = (status: number, type: string) =>
    new Response('body', { status, headers: { 'content-type': type } });

  it('keeps a JavaScript 200', () => {
    const ok = reply(200, 'text/javascript; charset=utf-8');
    expect(cacheableChunkResponse(ok)).toBe(ok);
  });

  it('refuses the index.html a missing chunk is rewritten to, which has status 200', () => {
    expect(cacheableChunkResponse(reply(200, 'text/html; charset=utf-8'))).toBeNull();
  });

  it('refuses errors and an empty response', () => {
    expect(cacheableChunkResponse(reply(503, 'text/javascript'))).toBeNull();
    expect(cacheableChunkResponse(null)).toBeNull();
  });
});

describe('notifyChunkUnavailable', () => {
  const chunkUrl = 'https://myk9show.com/assets/scripts/es-abc12345.js';
  const message = { type: ON_DEMAND_CHUNK_UNAVAILABLE, url: chunkUrl };

  it('tells only the tab that asked for the chunk', async () => {
    const requester = { postMessage: vi.fn() };
    const other = { postMessage: vi.fn() };
    const clients = {
      get: vi.fn().mockResolvedValue(requester),
      matchAll: vi.fn().mockResolvedValue([requester, other]),
    };
    await notifyChunkUnavailable(clients, chunkUrl, 'client-1');
    expect(clients.get).toHaveBeenCalledWith('client-1');
    expect(requester.postMessage).toHaveBeenCalledWith(message);
    expect(other.postMessage).not.toHaveBeenCalled();
  });

  it('drops the message when the asking tab has closed, rather than telling other tabs', async () => {
    const other = { postMessage: vi.fn() };
    const clients = {
      get: vi.fn().mockResolvedValue(undefined),
      matchAll: vi.fn().mockResolvedValue([other]),
    };
    await notifyChunkUnavailable(clients, chunkUrl, 'gone');
    expect(other.postMessage).not.toHaveBeenCalled();
  });

  it('tells every open window only when the request names no tab', async () => {
    const a = { postMessage: vi.fn() };
    const b = { postMessage: vi.fn() };
    const clients = { get: vi.fn(), matchAll: vi.fn().mockResolvedValue([a, b]) };
    await notifyChunkUnavailable(clients, chunkUrl);
    expect(clients.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(a.postMessage).toHaveBeenCalledWith(message);
    expect(b.postMessage).toHaveBeenCalledWith(message);
  });
});

describe('splitManifest', () => {
  const entry = (url: string) => ({ url, revision: null });

  it('keeps the named on-demand chunks out of the first download and lists them apart', () => {
    const { precache, onDemand } = splitManifest(
      [
        entry('assets/scripts/react-pdf.browser-AbCd1234.js'),
        entry('assets/scripts/es-AbCd1234.js'),
        entry('assets/scripts/es-419-AbCd1234.js'),
        entry('assets/scripts/index-AbCd1234.js'),
        entry('index.html'),
      ],
      ['react-pdf.browser', 'es']
    );
    expect(onDemand.map(e => e.url)).toEqual([
      'assets/scripts/react-pdf.browser-AbCd1234.js',
      'assets/scripts/es-AbCd1234.js',
    ]);
    expect(precache.map(e => e.url)).toEqual([
      'assets/scripts/es-419-AbCd1234.js',
      'assets/scripts/index-AbCd1234.js',
      'index.html',
    ]);
  });

  it('matches a leading slash and puts everything in the precache when no names are given', () => {
    expect(isOnDemandChunkUrl('/assets/scripts/es-AbCd1234.js', ['es'])).toBe(true);
    expect(splitManifest([entry('assets/scripts/es-AbCd1234.js')], []).precache).toHaveLength(1);
  });
});

describe('assertChunkResponse', () => {
  const reply = (status: number, type: string) =>
    new Response('x', { status, headers: { 'content-type': type } });

  it('passes JavaScript through', () => {
    const ok = reply(200, 'text/javascript');
    expect(assertChunkResponse(ok)).toBe(ok);
  });

  it('throws for a 503 and for the index.html a removed chunk is rewritten to', () => {
    expect(() => assertChunkResponse(reply(503, 'text/javascript'))).toThrow();
    expect(() => assertChunkResponse(reply(200, 'text/html'))).toThrow();
  });
});
