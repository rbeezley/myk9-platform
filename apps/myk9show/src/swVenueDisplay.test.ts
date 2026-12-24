import { describe, expect, it, vi } from 'vitest';
import { isVenueDisplayPath } from './utils/venueDisplayRoutes';
import {
  VENUE_DISPLAY_HELD_TAG,
  VENUE_DISPLAY_HELD_TITLE,
  browserAllowsQuietPush,
  choosePushPresentation,
  hasVisibleVenueDisplay,
  isVenueDisplayUrlPath,
  presentPush,
  type PushWindowClient,
  type ShownNotification,
} from './swVenueDisplay';

const ORIGIN = 'https://myk9show.com';
const CHROME_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15';
const FIREFOX_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const IOS_CHROME_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';

const PATHS = [
  '/tv/show-1',
  '/tv/show-1/',
  '/tv/show-1//',
  '/TV/show-1',
  '/Tv/show-1',
  '/%74v/show-1',
  '/%54V/show-1',
  '/tv/show%2F1',
  '/tv/%E0%A4%A',
  '/',
  '/tv',
  '/tv/',
  '/tvshows',
  '/TVshows',
  '/shows/tv/1',
  '/tv/show-1/extra',
  '/at-show',
  '/my-entries',
  '//tv/show-1',
];

describe('isVenueDisplayUrlPath', () => {
  it.each(PATHS)('agrees with the app router about %s', path => {
    expect(isVenueDisplayUrlPath(path)).toBe(isVenueDisplayPath(path));
  });

  it('matches the board and nothing personal', () => {
    expect(isVenueDisplayUrlPath('/tv/show-1')).toBe(true);
    expect(isVenueDisplayUrlPath('/%74v/show-1')).toBe(true);
    expect(isVenueDisplayUrlPath('/my-entries')).toBe(false);
    expect(isVenueDisplayUrlPath('/tvshows')).toBe(false);
  });
});

function client(path: string, visibilityState: DocumentVisibilityState): PushWindowClient {
  return { url: `${ORIGIN}${path}`, visibilityState };
}

describe('hasVisibleVenueDisplay', () => {
  it('is true when a visible window shows the board', () => {
    expect(
      hasVisibleVenueDisplay([client('/my-entries', 'hidden'), client('/TV/show-1', 'visible')])
    ).toBe(true);
  });

  it('is false when the board is only in a hidden window', () => {
    expect(hasVisibleVenueDisplay([client('/tv/show-1', 'hidden')])).toBe(false);
  });

  it('is false when the visible window is a personal page', () => {
    expect(hasVisibleVenueDisplay([client('/my-entries', 'visible')])).toBe(false);
  });

  it('ignores a client with an unreadable URL', () => {
    expect(hasVisibleVenueDisplay([{ url: 'not a url', visibilityState: 'visible' }])).toBe(false);
  });
});

describe('browserAllowsQuietPush', () => {
  it('allows Chromium browsers to show nothing', () => {
    expect(browserAllowsQuietPush(CHROME_UA)).toBe(true);
  });

  it.each([SAFARI_UA, FIREFOX_UA, IOS_CHROME_UA])('asks for a neutral notice on %s', ua => {
    expect(browserAllowsQuietPush(ua)).toBe(false);
  });
});

describe('choosePushPresentation', () => {
  const board = [client('/tv/show-1', 'visible')];

  it('shows normally when no visible window is on the board', () => {
    expect(choosePushPresentation([client('/my-entries', 'visible')], CHROME_UA)).toBe('show');
    expect(choosePushPresentation([], SAFARI_UA)).toBe('show');
  });

  it('holds the push on Chromium while the board is visible', () => {
    expect(choosePushPresentation(board, CHROME_UA)).toBe('hold');
  });

  it('uses the neutral notice elsewhere while the board is visible', () => {
    expect(choosePushPresentation(board, SAFARI_UA)).toBe('neutral');
  });
});

describe('presentPush', () => {
  const OPTIONS: NotificationOptions = {
    body: 'Spot offered for Rex in Novice A. Accept by 6 PM.',
    tag: 'waitlist_offer',
  };

  function presenter(
    clients: readonly PushWindowClient[],
    userAgent = CHROME_UA,
    shown: readonly ShownNotification[] = []
  ) {
    return {
      matchWindowClients: vi.fn(async () => clients),
      showNotification: vi.fn(async () => undefined),
      getNotifications: vi.fn(async () => shown),
      userAgent,
    };
  }

  it('clears notices already on screen once a board is visible, keeping the neutral one', async () => {
    const earlier = { tag: 'waitlist_offer', close: vi.fn() };
    const held = { tag: VENUE_DISPLAY_HELD_TAG, close: vi.fn() };
    const p = presenter([client('/tv/show-1', 'visible')], CHROME_UA, [earlier, held]);
    await presentPush('Wait list offer', OPTIONS, p);
    expect(earlier.close).toHaveBeenCalledOnce();
    expect(held.close).not.toHaveBeenCalled();
  });

  it('leaves earlier notices alone when no board is visible', async () => {
    const earlier = { tag: 'waitlist_offer', close: vi.fn() };
    const p = presenter([client('/my-entries', 'visible')], CHROME_UA, [earlier]);
    await presentPush('Wait list offer', OPTIONS, p);
    expect(earlier.close).not.toHaveBeenCalled();
  });

  it('shows the push as sent when no visible window is on the board', async () => {
    const p = presenter([client('/tv/show-1', 'hidden'), client('/my-entries', 'visible')]);
    await presentPush('Wait list offer', OPTIONS, p);
    expect(p.showNotification).toHaveBeenCalledWith('Wait list offer', OPTIONS);
  });

  it('shows nothing over a visible board on Chromium', async () => {
    const p = presenter([client('/tv/show-1', 'visible')]);
    await presentPush('Wait list offer', OPTIONS, p);
    expect(p.showNotification).not.toHaveBeenCalled();
  });

  it('shows only a neutral notice, with none of the private text, elsewhere', async () => {
    const p = presenter([client('/tv/show-1', 'visible')], SAFARI_UA);
    await presentPush('Wait list offer', OPTIONS, p);
    expect(p.showNotification).toHaveBeenCalledTimes(1);
    const [title, options] = p.showNotification.mock.calls[0] as unknown as [
      string,
      NotificationOptions,
    ];
    expect(title).toBe(VENUE_DISPLAY_HELD_TITLE);
    expect(options.tag).toBe(VENUE_DISPLAY_HELD_TAG);
    expect(JSON.stringify(options)).not.toMatch(/Rex|Novice|offer/i);
  });

  it('shows the push as before when the windows cannot be read', async () => {
    const p = presenter([]);
    p.matchWindowClients.mockRejectedValueOnce(new Error('no clients'));
    await presentPush('Wait list offer', OPTIONS, p);
    expect(p.showNotification).toHaveBeenCalledWith('Wait list offer', OPTIONS);
  });
});

describe('presentPush after a sign-out (MYK9-3447)', () => {
  it('shows only the neutral notice', async () => {
    const showNotification = vi.fn().mockResolvedValue(undefined);

    await presentPush(
      'Private title',
      { body: 'private' },
      {
        matchWindowClients: async () => [],
        showNotification,
        getNotifications: async () => [],
        userAgent: CHROME_UA,
        isSignedOut: async () => true,
      }
    );

    expect(showNotification).toHaveBeenCalledTimes(1);
    expect(showNotification).toHaveBeenCalledWith(
      VENUE_DISPLAY_HELD_TITLE,
      expect.objectContaining({ tag: VENUE_DISPLAY_HELD_TAG })
    );
  });
});
