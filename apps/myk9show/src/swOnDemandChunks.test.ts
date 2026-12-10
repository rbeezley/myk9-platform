import { describe, it, expect, vi } from 'vitest';
import {
  ON_DEMAND_CHUNK_CACHE,
  ON_DEMAND_CHUNK_UNAVAILABLE,
  carryForwardPrecachedChunks,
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

  it('falls back to every open window when the requester is unknown or gone', async () => {
    const a = { postMessage: vi.fn() };
    const b = { postMessage: vi.fn() };
    const clients = {
      get: vi.fn().mockResolvedValue(undefined),
      matchAll: vi.fn().mockResolvedValue([a, b]),
    };
    await notifyChunkUnavailable(clients, chunkUrl, 'gone');
    await notifyChunkUnavailable(clients, chunkUrl);
    expect(clients.matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    expect(a.postMessage).toHaveBeenCalledTimes(2);
    expect(b.postMessage).toHaveBeenCalledWith(message);
  });
});

describe('carryForwardPrecachedChunks', () => {
  function fakeCaches(precached: string[], alreadyKept: string[] = []) {
    const stores = new Map<string, Map<string, Response>>();
    const store = (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      return stores.get(name)!;
    };
    for (const path of precached) {
      store('workbox-precache-v2-https://myk9show.com/').set(
        `https://myk9show.com${path}`,
        new Response(path)
      );
    }
    store('unrelated-cache').set(
      'https://myk9show.com/assets/scripts/es-zzzzzzzz.js',
      new Response('no')
    );
    for (const path of alreadyKept)
      store(ON_DEMAND_CHUNK_CACHE).set(`https://myk9show.com${path}`, new Response('kept'));
    const open = async (name: string) => {
      const entries = store(name);
      return {
        keys: async () => [...entries.keys()].map(url => new Request(url)),
        match: async (request: Request) => entries.get(request.url)?.clone(),
        put: async (request: Request, response: Response) =>
          void entries.set(request.url, response),
      } as unknown as Cache;
    };
    return { stores, caches: { keys: async () => [...stores.keys()], open } };
  }

  it('copies the precached on-demand chunks across and nothing else', async () => {
    const { stores, caches } = fakeCaches([
      '/assets/scripts/react-pdf.browser-AbCd1234.js',
      '/assets/scripts/es-AbCd1234.js',
      '/assets/scripts/es-419-AbCd1234.js',
      '/assets/scripts/index-AbCd1234.js',
    ]);
    await carryForwardPrecachedChunks(caches, ['react-pdf.browser', 'es']);
    expect([...stores.get(ON_DEMAND_CHUNK_CACHE)!.keys()].sort()).toEqual([
      'https://myk9show.com/assets/scripts/es-AbCd1234.js',
      'https://myk9show.com/assets/scripts/react-pdf.browser-AbCd1234.js',
    ]);
  });

  it('leaves an entry that is already kept untouched', async () => {
    const path = '/assets/scripts/es-AbCd1234.js';
    const { stores, caches } = fakeCaches([path], [path]);
    await carryForwardPrecachedChunks(caches, ['es']);
    expect(
      await stores.get(ON_DEMAND_CHUNK_CACHE)!.get(`https://myk9show.com${path}`)!.text()
    ).toBe('kept');
  });
});
