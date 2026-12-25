import { afterEach, describe, expect, it, vi } from 'vitest';
import { OFFLINE_SHELL_ALLOWLIST, loadRingsideNavigation } from './ringsideNavigation';

const request = new Request('https://myk9show.com/at-show/show-1');
const shell = () => Promise.resolve(new Response('cached shell', { status: 200 }));
const appDocument = () =>
  new Response('<meta name="myk9-supabase-origin" content="test">', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('loadRingsideNavigation', () => {
  it('returns the current app document while online', async () => {
    const current = appDocument();
    const fetchDocument = vi.fn<typeof fetch>().mockResolvedValue(current);
    const fallback = vi.fn(shell);

    expect(await loadRingsideNavigation(request, fallback, fetchDocument, 3000)).toBe(current);
    expect(await current.text()).toContain('myk9-supabase-origin');
    expect(fetchDocument).toHaveBeenCalledWith(request, {
      cache: 'no-store',
      signal: expect.any(AbortSignal),
    });
    expect(fallback).not.toHaveBeenCalled();
  });

  it.each([500, 503])('uses the shell for an HTTP %i response', async status => {
    const fallback = vi.fn(shell);
    const fetchDocument = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('error', { status }));

    expect((await loadRingsideNavigation(request, fallback, fetchDocument, 3000)).status).toBe(200);
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('uses the shell for a captive portal HTML page with HTTP 200', async () => {
    const fallback = vi.fn(shell);
    const fetchDocument = vi.fn<typeof fetch>().mockResolvedValue(
      new Response('<html>Sign in to venue wifi</html>', {
        headers: { 'content-type': 'text/html' },
      })
    );

    expect(
      await (await loadRingsideNavigation(request, fallback, fetchDocument, 3000)).text()
    ).toBe('cached shell');
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('uses the shell for a redirected portal page', async () => {
    const fallback = vi.fn(shell);
    const portal = appDocument();
    Object.defineProperty(portal, 'redirected', { value: true });
    const fetchDocument = vi.fn<typeof fetch>().mockResolvedValue(portal);

    expect(await (await loadRingsideNavigation(request, fallback, fetchDocument)).text()).toBe(
      'cached shell'
    );
  });

  it('uses the shell when fetch rejects offline', async () => {
    const fallback = vi.fn(shell);
    const fetchDocument = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));

    expect(await (await loadRingsideNavigation(request, fallback, fetchDocument)).text()).toBe(
      'cached shell'
    );
  });

  it('uses the shell after a bounded wait if the uplink stalls', async () => {
    vi.useFakeTimers();
    const fallback = vi.fn(shell);
    let signal: AbortSignal | undefined;
    const fetchDocument = vi.fn<typeof fetch>().mockImplementation((_input, init) => {
      signal = init?.signal ?? undefined;
      return new Promise<Response>(() => {});
    });

    const navigation = loadRingsideNavigation(request, fallback, fetchDocument, 3000);
    await vi.advanceTimersByTimeAsync(3000);

    expect((await navigation).status).toBe(200);
    expect(signal?.aborted).toBe(true);
    expect(fallback).toHaveBeenCalledOnce();
  });

  it('uses the shell when the document body stalls after headers', async () => {
    vi.useFakeTimers();
    const fallback = vi.fn(shell);
    const response = appDocument();
    vi.spyOn(response, 'clone').mockReturnValue({
      text: () => new Promise<string>(() => {}),
    } as Response);
    const fetchDocument = vi.fn<typeof fetch>().mockResolvedValue(response);

    const navigation = loadRingsideNavigation(request, fallback, fetchDocument, 3000);
    await vi.advanceTimersByTimeAsync(3000);

    expect((await navigation).status).toBe(200);
    expect(fallback).toHaveBeenCalledOnce();
  });
});

describe('OFFLINE_SHELL_ALLOWLIST', () => {
  // Workbox NavigationRoute tests the allowlist against pathname + search, not pathname alone.
  const covered = (path: string) => {
    const url = new URL(path, 'https://myk9show.com');
    return OFFLINE_SHELL_ALLOWLIST.some(re => re.test(url.pathname + url.search));
  };

  it.each(['/tv/show-1', '/tv/show-1/', '/TV/show-1', '/tv/show-1?trial=t-1'])(
    'covers venue TV board path %s',
    path => {
      expect(covered(path)).toBe(true);
    }
  );

  it.each(['/tv', '/tvshows', '/tv/show-1/extra'])('leaves %s off the board entry', path => {
    expect(covered(path)).toBe(false);
  });

  it.each([
    '/app',
    '/app?source=pwa',
    '/at-show',
    '/at-show/show-1',
    '/at-show/abc?view=all',
    '/shows',
    '/shows/abc',
    '/shows?month=2026-11',
  ])('covers %s', path => {
    expect(covered(path)).toBe(true);
  });

  it.each([
    '/exhibitor/entries',
    '/exhibitor/entries/',
    '/exhibitor/entries/abc',
    '/exhibitor/entries?resultEntryId=1',
    '/exhibitor/entries?waitlistOffer=o-9&tab=upcoming',
  ])('covers My Shows path %s', path => {
    expect(covered(path)).toBe(true);
  });

  it.each([
    '/scoring/classes/c1/entries',
    '/scoring/classes/c1/entries/',
    '/scoring/classes/c1/entries?view=all',
    '/scoring/classes/c1/entries/e1',
    '/scoring/classes/c1/entries/e1?x=1',
    '/secretary/register/s1',
    '/secretary/register/s1/',
    '/secretary/register/s1?step=2',
  ])('covers scoresheet and late-entry path %s (MYK9-3134)', path => {
    expect(covered(path)).toBe(true);
  });

  it.each([
    '/scoring',
    '/scoring/classes',
    '/scoring/classes/c1',
    '/scoring/classes/c1/entriesx',
    '/scoring/classes/c1/entries/e1/extra',
    '/scoring/classes//entries',
    '/secretary/register',
    '/secretary/register/',
    '/secretary/registerx/s1',
    '/secretary/register/s1/extra',
    '/secretary/dashboard',
    '/secretary/messages',
    '/secretary/volunteers',
  ])('leaves %s untouched (MYK9-3134)', path => {
    expect(covered(path)).toBe(false);
  });

  it.each(['/judge/dashboard', '/judge/dashboard/', '/judge/dashboard?source=pwa'])(
    'covers judge home path %s (MYK9-3568)',
    path => {
      expect(covered(path)).toBe(true);
    }
  );

  it.each([
    '/judge/scores-not-sent',
    '/judge/scores-not-sent/',
    '/judge/scores-not-sent?source=pwa',
  ])('covers unsent scores path %s (MYK9-3575)', path => {
    expect(covered(path)).toBe(true);
  });

  it.each(['/judge/scores-not-sentx', '/judge/scores-not-sent/extra'])(
    'leaves %s untouched (MYK9-3575)',
    path => {
      expect(covered(path)).toBe(false);
    }
  );

  it.each(['/judge', '/judge/dashboardx', '/judge/dashboard/extra', '/judge/stats'])(
    'leaves %s untouched (MYK9-3568)',
    path => {
      expect(covered(path)).toBe(false);
    }
  );

  it.each([
    '/exhibitor',
    '/exhibitor/account',
    '/exhibitor/entries-foo',
    '/exhibitor/entries-foo?x=1',
    '/exhibitor/entriesx/1',
    '/exhibitor/entriesx?x=1',
  ])('leaves other exhibitor path %s untouched', path => {
    expect(covered(path)).toBe(false);
  });

  it.each([
    '/',
    '/account',
    '/showsomething',
    '/showsx',
    '/showsx?x=1',
    '/entries',
    '/at-shows',
    '/at-showx',
    '/at-showx?x=1',
    '/exhibitors/entries',
  ])('leaves %s untouched', path => {
    expect(covered(path)).toBe(false);
  });
});
