/**
 * MYK9-2949: a sign-in or recovery link must not reach analytics, the remote
 * log or the persisted `myk9show_logs`, on startup, navigation or any event,
 * with production logging on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN_MARKERS = [
  'SYNTH_TOKEN_HASH_9f2',
  'SYNTH_ACCESS_TOKEN_77a',
  'SYNTH_REFRESH_31c',
  'SYNTH_REFERRER_TOKEN_5d',
  'SYNTH_REDIRECT_8e',
  'token_hash',
  'access_token',
  'refresh_token',
  'type=recovery',
];
/** Live payloads also carry no referrer at all, not even a scrubbed one. */
const MARKERS = [...TOKEN_MARKERS, 'mail.example.com', 'referrer'];
const CALLBACK_PATH =
  '/auth/callback?token_hash=SYNTH_TOKEN_HASH_9f2&type=recovery&redirect=%2Freset-password%3Fnext%3DSYNTH_REDIRECT_8e#access_token=SYNTH_ACCESS_TOKEN_77a&refresh_token=SYNTH_REFRESH_31c';
const REFERRER = 'https://mail.example.com/open?link=token_hash%3DSYNTH_REFERRER_TOKEN_5d';
const SHOW_ID = '3f1c2b4a-1111-4222-8333-944455556666';

const env = import.meta.env as Record<string, unknown>;
const savedEnv = { ...env };
const fetchMock = vi.fn().mockResolvedValue({ ok: true });
const ddRum = { addUserAction: vi.fn(), addError: vi.fn() };
const gtag = vi.fn();
const mixpanel = { track: vi.fn() };

function expectNoMarkers(label: string, payload: unknown, markers = MARKERS): void {
  const serialized = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const marker of markers) {
    expect(serialized, `${label} carries ${marker}`).not.toContain(marker);
  }
}

let activeLogger: { destroy: () => void } | undefined;

async function bootMonitoring() {
  vi.resetModules();
  const { monitoring } = await import('@/services/MonitoringService');
  const { logger } = await import('@/services/LoggingService');
  activeLogger = logger;
  return { monitoring, logger };
}

describe('MYK9-2949 analytics and logs hold no sign-in link data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(env, {
      DEV: false,
      PROD: true,
      VITE_LOG_ENDPOINT: 'https://logs.example.com/receive-logs',
      VITE_ANALYTICS_ENDPOINT: 'https://analytics.example.com/events',
      VITE_DATADOG_CLIENT_TOKEN: 'test-token',
    });
    vi.stubGlobal('fetch', fetchMock);
    Object.assign(window, { gtag, mixpanel, DD_RUM: ddRum });
    Object.defineProperty(document, 'referrer', { value: REFERRER, configurable: true });
    window.history.replaceState(null, '', CALLBACK_PATH);
  });

  afterEach(() => {
    activeLogger?.destroy(); // stop RemoteTransport's flush interval before fetch is unstubbed
    activeLogger = undefined;
    for (const key of Object.keys(env)) {
      if (!(key in savedEnv)) delete env[key];
    }
    Object.assign(env, savedEnv);
    vi.unstubAllGlobals();
    delete (window as { gtag?: unknown }).gtag;
    delete (window as { mixpanel?: unknown }).mixpanel;
    delete (window as { DD_RUM?: unknown }).DD_RUM;
    Object.defineProperty(document, 'referrer', { value: '', configurable: true });
    window.history.replaceState(null, '', '/');
  });

  it('templates startup, navigation and ordinary events everywhere they are sent or stored', async () => {
    const { monitoring, logger } = await bootMonitoring();

    // Navigation away from the callback, still carrying a nested redirect.
    window.history.replaceState(null, '', `/shows/${SHOW_ID}?redirect=SYNTH_REDIRECT_8e`);
    monitoring.trackPageView();

    // An ordinary event whose caller tries to put the raw link back.
    monitoring.trackUserEvent('button_click', {
      target: CALLBACK_PATH,
      url: `https://myk9show.com${CALLBACK_PATH}`,
      referrer: REFERRER,
      redirectTo: '/reset-password?token=SYNTH_REDIRECT_8e',
      context: { href: `https://myk9show.com${CALLBACK_PATH}`, referer: REFERRER },
    });
    monitoring.trackFeatureUsage('lazy_loading', {
      from: CALLBACK_PATH,
      referrer: REFERRER,
      steps: [{ referer: REFERRER }],
    });
    monitoring.trackApiCall('GET', `${CALLBACK_PATH}`, 200, 12, {
      referrer: REFERRER,
      returnTo: `https://myk9show.com${CALLBACK_PATH}`,
    });
    // A navigation-style metric over the production warn threshold (LCP 2.5 s).
    monitoring.recordPerformanceMetric('webvitals.lcp', 9000, 'ms', {
      url: `https://myk9show.com${CALLBACK_PATH}`,
      referrer: REFERRER,
    });
    await logger.flush();

    const pageViews = monitoring.getUserEvents().filter(e => e.event === 'page_view');
    expect(pageViews.map(e => e.properties?.url)).toEqual([
      `${window.location.origin}/auth/callback`,
      `${window.location.origin}/shows/${SHOW_ID}`,
    ]);

    expectNoMarkers('in-memory events', monitoring.getUserEvents());
    expectNoMarkers('performance metrics', monitoring.getPerformanceMetrics());
    expect(ddRum.addUserAction).toHaveBeenCalled();
    expectNoMarkers('DD_RUM', ddRum.addUserAction.mock.calls);
    expectNoMarkers('gtag', gtag.mock.calls);
    expectNoMarkers('mixpanel', mixpanel.track.mock.calls);
    expect(gtag.mock.calls.filter(([, name]) => name === 'page_view')).toHaveLength(2);
    expect(mixpanel.track.mock.calls.filter(([name]) => name === 'page_view')).toHaveLength(2);

    const bodies = fetchMock.mock.calls.map(([, init]) => (init as RequestInit).body);
    expect(bodies.length).toBeGreaterThan(0);
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain(
      'https://logs.example.com/receive-logs'
    );
    expectNoMarkers('network bodies', bodies);

    const stored = localStorage.getItem('myk9show_logs') ?? '';
    expect(stored).toContain('User Action: page_view');
    // The user-action log keeps the visited route (origin + path) for each page view.
    expect(stored).toContain(`"url":"${window.location.origin}/shows/${SHOW_ID}"`);
    expect(stored).toContain('Performance issue detected: webvitals.lcp');
    expectNoMarkers('myk9show_logs', stored);
  });

  it('purges entries left by older builds on startup without touching show data', async () => {
    const leaked = {
      message: 'User Action: page_view',
      metadata: { url: `https://myk9show.com${CALLBACK_PATH}`, referrer: REFERRER },
    };
    const clean = { message: 'User Action: button_click', metadata: { url: '/home' } };
    localStorage.setItem('myk9show_logs', JSON.stringify([leaked, clean]));
    localStorage.setItem('myk9show-offline-scores', '{"armband":12}');

    await bootMonitoring();

    const stored = localStorage.getItem('myk9show_logs') ?? '';
    expectNoMarkers('myk9show_logs after purge', stored, TOKEN_MARKERS);
    expect(stored).toContain('User Action: button_click');
    expect(localStorage.getItem('myk9show-offline-scores')).toBe('{"armband":12}');
  });
});
