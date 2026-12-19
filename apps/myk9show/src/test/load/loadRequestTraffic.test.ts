import { describe, expect, it } from 'vitest';
import {
  cancelReason,
  endpointKey,
  mergeRequestTraffic,
  renderRequestTraffic,
  requestTrafficSummaryRows,
  RequestTrafficTally,
} from './loadRequestTraffic';

const REST = 'https://abc.supabase.co/rest/v1';
const T0 = 1_785_283_200_000;

describe('endpointKey', () => {
  it('names Supabase requests by path only, dropping ids and queries', () => {
    expect(endpointKey(`${REST}/dogs?id=eq.123&select=*`)).toBe('rest/dogs');
    expect(endpointKey(`${REST}/rpc/get_shows_judges`)).toBe('rpc/get_shows_judges');
    expect(endpointKey('https://abc.supabase.co/auth/v1/token?grant_type=password')).toBe(
      'auth/token'
    );
    expect(endpointKey('https://abc.supabase.co/functions/v1/stripe-checkout')).toBe(
      'functions/stripe-checkout'
    );
    expect(endpointKey('https://abc.supabase.co/realtime/v1/websocket?apikey=k')).toBe('realtime');
  });

  it('ignores the app itself and malformed urls', () => {
    expect(endpointKey('http://127.0.0.1:5173/assets/index.js')).toBeUndefined();
    expect(endpointKey('not a url')).toBeUndefined();
  });
});

describe('RequestTrafficTally', () => {
  it('counts per device, keeps preflights out, and tracks in-flight peaks and cancels', () => {
    const tally = new RequestTrafficTally();
    const a = tally.device();
    const b = tally.device();

    a.start('a1', `${REST}/dogs`, 'GET', T0);
    a.start('a2', `${REST}/rpc/get_shows_judges`, 'POST', T0 + 100);
    a.start('a3', `${REST}/dogs`, 'OPTIONS', T0 + 100); // preflight
    a.start('a4', 'http://127.0.0.1:5173/assets/app.js', 'GET', T0 + 100); // not API
    b.start('b1', `${REST}/shows`, 'GET', T0 + 200);
    a.finish('a1', T0 + 300);
    a.cancel('a2', 'cancelled by the page', T0 + 400);
    b.finish('b1', T0 + 500);
    a.start('a5', `${REST}/dogs`, 'GET', T0 + 61_000); // after its first minute
    a.cancel('nope', 'ignored', T0 + 62_000); // unknown id: not counted

    const observation = tally.observation();
    expect(observation.devices).toEqual([
      { requests: 4, apiRequests: 3, firstMinuteApiRequests: 2, maxInFlight: 2 },
      { requests: 1, apiRequests: 1, firstMinuteApiRequests: 1, maxInFlight: 1 },
    ]);
    expect(observation.endpoints).toEqual({
      'rest/dogs': 2,
      'rpc/get_shows_judges': 1,
      'rest/shows': 1,
    });
    expect(observation.preflightRequests).toBe(1);
    expect(observation.cancelReasons).toEqual({ 'cancelled by the page': 1 });
    // Three requests were in flight together (a1, a2, b1) within one second.
    expect(Math.max(...Object.values(observation.inFlightBySecond))).toBe(3);
  });

  it('labels why the browser ended a request', () => {
    expect(cancelReason({ canceled: true })).toBe('cancelled by the page');
    expect(cancelReason({ errorText: 'net::ERR_ABORTED' })).toBe('network: ERR_ABORTED');
    expect(cancelReason({ blockedReason: 'csp' })).toBe('blocked: csp');
    expect(cancelReason({})).toBe('network: unknown');
  });
});

describe('merging and rendering', () => {
  const shard = (dogs: number, peak: number) => {
    const tally = new RequestTrafficTally();
    const device = tally.device();
    for (let index = 0; index < dogs; index += 1) {
      device.start(`r${index}`, `${REST}/dogs`, 'GET', T0);
    }
    for (let index = 0; index < dogs - peak; index += 1) device.finish(`r${index}`, T0 + 10);
    return tally.observation();
  };

  it('adds same-second peaks across shards and concatenates devices', () => {
    const merged = mergeRequestTraffic([shard(3, 3), shard(2, 2)]);
    expect(merged?.devices).toHaveLength(2);
    expect(merged?.endpoints['rest/dogs']).toBe(5);
    expect(merged?.inFlightBySecond[String(Math.floor(T0 / 1000))]).toBe(5);
  });

  it('is absent, not zero, when any shard recorded nothing', () => {
    expect(mergeRequestTraffic([shard(1, 1), undefined])).toBeUndefined();
    expect(renderRequestTraffic(undefined)).toContain('missing');
    expect(requestTrafficSummaryRows(undefined)[0]).toContain('missing');
  });

  it('renders what is measured and what is not', () => {
    const text = renderRequestTraffic(mergeRequestTraffic([shard(3, 3)]));
    expect(text).toContain('first minute');
    expect(text).toContain('| rest/dogs | 3 | 100% |');
    expect(text).toContain('Not measured here');
    expect(text).toContain('API readers are not included');
  });
});

describe('first-minute window', () => {
  it('opens at the workflow start, not at page setup or the first request', () => {
    const tally = new RequestTrafficTally();
    const d = tally.device();
    d.beginWorkflow(T0 + 10_000);
    d.start('early', `${REST}/dogs`, 'GET', T0 + 5_000);
    d.start('in', `${REST}/dogs`, 'GET', T0 + 30_000);
    d.start('out', `${REST}/dogs`, 'GET', T0 + 71_000);
    expect(tally.observation().devices[0].firstMinuteApiRequests).toBe(1);
  });
});

describe('in-flight across second boundaries', () => {
  it('carries a request that spans seconds into every second it was outstanding', () => {
    const a = new RequestTrafficTally();
    const b = new RequestTrafficTally();
    const da = a.device();
    const db = b.device();
    da.start('a', `${REST}/dogs`, 'GET', T0 + 500);
    db.start('b', `${REST}/dogs`, 'GET', T0 + 900);
    da.finish('a', T0 + 3_200);
    db.finish('b', T0 + 3_300);
    const merged = mergeRequestTraffic([a.observation(T0 + 4_000), b.observation(T0 + 4_000)]);
    const second = Math.floor(T0 / 1000);
    // Both were outstanding for seconds 1 and 2 even though no event fell inside them.
    expect(merged?.inFlightBySecond[String(second + 1)]).toBe(2);
    expect(merged?.inFlightBySecond[String(second + 2)]).toBe(2);
    expect(merged?.inFlightBySecond[String(second + 4)] ?? 0).toBe(0);
  });

  it('counts a request still outstanding when the observation is taken', () => {
    const tally = new RequestTrafficTally();
    tally.device().start('open', `${REST}/dogs`, 'GET', T0 + 500);
    const observation = tally.observation(T0 + 5_500);
    const final = String(Math.floor((T0 + 5_500) / 1000));
    expect(observation.inFlightBySecond[final]).toBe(1);
  });
});
