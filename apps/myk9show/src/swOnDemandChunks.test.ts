import { describe, it, expect, vi } from 'vitest';
import {
  ON_DEMAND_CHUNK_UNAVAILABLE,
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
  it('posts the unavailable message to every open window', async () => {
    const a = { postMessage: vi.fn() };
    const b = { postMessage: vi.fn() };
    const matchAll = vi.fn().mockResolvedValue([a, b]);
    await notifyChunkUnavailable(
      { matchAll },
      'https://myk9show.com/assets/scripts/es-abc12345.js'
    );
    expect(matchAll).toHaveBeenCalledWith({ type: 'window', includeUncontrolled: true });
    const message = {
      type: ON_DEMAND_CHUNK_UNAVAILABLE,
      url: 'https://myk9show.com/assets/scripts/es-abc12345.js',
    };
    expect(a.postMessage).toHaveBeenCalledWith(message);
    expect(b.postMessage).toHaveBeenCalledWith(message);
  });
});
