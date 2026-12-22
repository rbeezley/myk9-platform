/**
 * Browser request traffic per device and per endpoint (MYK9-3229).
 *
 * Run 50378802174 had 842 REST requests inside ten seconds of five browsers
 * starting, found only by reading Supabase logs afterwards. This records the same
 * facts as they happen, from the browser's own network events, so every run says
 * how many API requests a device made, to which endpoints, how many were in
 * flight at once, and why the browser cancelled the ones it did.
 *
 * Measured, not estimated: every number is a count of observed browser requests.
 * Not covered: API readers (virtual users) never open a browser, so they are in
 * the run's request totals but not in per-device or in-flight figures, and nothing
 * here sees the server side (504s, statement cancellations, pool waits).
 *
 * Only the URL path is kept, with ids and query strings dropped.
 */

/** The first minute of a device's life, the window of the "under 60 requests" budget. */
export const FIRST_MINUTE_MS = 60_000;
const MAX_ENDPOINT_KEYS = 200;
/** Longest quiet stretch carried forward, so a bad clock cannot loop for hours. */
const MAX_CARRY_SECONDS = 7_200;
const OVERFLOW_ENDPOINT = '(other endpoints)';

export interface DeviceTraffic {
  /** Every request the page issued, static assets included. */
  readonly requests: number;
  /** Supabase requests: REST, RPC, auth, functions and realtime. */
  readonly apiRequests: number;
  readonly firstMinuteApiRequests: number;
  readonly maxInFlight: number;
}

export interface RequestTrafficObservation {
  readonly devices: readonly DeviceTraffic[];
  /** API requests by endpoint. */
  readonly endpoints: Readonly<Record<string, number>>;
  /** CORS preflights, kept out of every count above. */
  readonly preflightRequests: number;
  /** Why the browser ended an API request without a response. */
  readonly cancelReasons: Readonly<Record<string, number>>;
  /** Peak API requests in flight within each epoch second, on this shard. */
  readonly inFlightBySecond: Readonly<Record<string, number>>;
}

/** Path-only name for a Supabase request, or undefined for anything else. */
export function endpointKey(url: string): string | undefined {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return undefined;
  }
  const rest = /^\/rest\/v1\/(?:rpc\/)?([A-Za-z0-9_]+)/.exec(path);
  if (rest) return `${path.startsWith('/rest/v1/rpc/') ? 'rpc' : 'rest'}/${rest[1]}`;
  const auth = /^\/auth\/v1\/([A-Za-z0-9_]+)/.exec(path);
  if (auth) return `auth/${auth[1]}`;
  const fn = /^\/functions\/v1\/([A-Za-z0-9_-]+)/.exec(path);
  if (fn) return `functions/${fn[1]}`;
  if (path.startsWith('/realtime/v1/')) return 'realtime';
  return undefined;
}

export interface DeviceTracker {
  /** The device's workflow began: its first minute is counted from here, not from page setup. */
  beginWorkflow(nowMs: number): void;
  start(requestId: string, url: string, method: string, nowMs: number): void;
  /** A response arrived (any status). */
  finish(requestId: string, nowMs: number): void;
  /** The request ended without a response. */
  cancel(requestId: string, reason: string, nowMs: number): void;
}

export class RequestTrafficTally {
  private readonly devices: {
    requests: number;
    apiRequests: number;
    firstMinuteApiRequests: number;
    maxInFlight: number;
  }[] = [];
  private readonly endpoints = new Map<string, number>();
  private readonly cancelReasons = new Map<string, number>();
  private readonly inFlightBySecond = new Map<number, number>();
  private preflightRequests = 0;
  private shardInFlight = 0;
  private lastSecond: number | undefined;

  /** One tracker per browser page: a page is a device. */
  device(): DeviceTracker {
    const stats = { requests: 0, apiRequests: 0, firstMinuteApiRequests: 0, maxInFlight: 0 };
    this.devices.push(stats);
    const inFlight = new Set<string>();
    let windowStartMs: number | undefined;
    let firstApiAtMs: number | undefined;
    const leave = (requestId: string, nowMs: number) => {
      if (!inFlight.has(requestId)) return false;
      const second = Math.floor(nowMs / 1_000);
      // The level before this event still counts for the second it ends in.
      this.advance(second);
      this.recordLevel(second);
      inFlight.delete(requestId);
      this.shardInFlight -= 1;
      return true;
    };
    return {
      beginWorkflow: nowMs => {
        windowStartMs = nowMs;
      },
      start: (requestId, url, method, nowMs) => {
        if (method.toUpperCase() === 'OPTIONS') {
          this.preflightRequests += 1;
          return;
        }
        stats.requests += 1;
        const key = endpointKey(url);
        if (!key) return;
        stats.apiRequests += 1;
        // Window opens at the recorded workflow start; a device never marked falls back to its first API request.
        firstApiAtMs ??= nowMs;
        const opensAt = windowStartMs ?? firstApiAtMs;
        if (nowMs >= opensAt && nowMs - opensAt < FIRST_MINUTE_MS)
          stats.firstMinuteApiRequests += 1;
        const known = this.endpoints.has(key) || this.endpoints.size < MAX_ENDPOINT_KEYS;
        const name = known ? key : OVERFLOW_ENDPOINT;
        this.endpoints.set(name, (this.endpoints.get(name) ?? 0) + 1);
        const second = Math.floor(nowMs / 1_000);
        this.advance(second);
        inFlight.add(requestId);
        this.shardInFlight += 1;
        stats.maxInFlight = Math.max(stats.maxInFlight, inFlight.size);
        this.recordLevel(second);
      },
      finish: (requestId, nowMs) => {
        leave(requestId, nowMs);
      },
      cancel: (requestId, reason, nowMs) => {
        if (!leave(requestId, nowMs)) return;
        this.cancelReasons.set(reason, (this.cancelReasons.get(reason) ?? 0) + 1);
      },
    };
  }

  /**
   * Peak for a second counts requests carried in from earlier seconds, not only
   * those that started or ended inside it: the level before any event in a second
   * is the level the previous second ended on.
   */
  private advance(second: number): void {
    const last = this.lastSecond;
    if (last !== undefined && second > last) {
      const carried = this.shardInFlight;
      for (let gap = last + 1; gap < Math.min(second, last + MAX_CARRY_SECONDS); gap += 1) {
        this.inFlightBySecond.set(gap, Math.max(this.inFlightBySecond.get(gap) ?? 0, carried));
      }
    }
    if (last === undefined || second > last) this.lastSecond = second;
  }

  private recordLevel(second: number): void {
    this.inFlightBySecond.set(
      second,
      Math.max(this.inFlightBySecond.get(second) ?? 0, this.shardInFlight)
    );
  }

  observation(nowMs: number = Date.now()): RequestTrafficObservation {
    if (this.lastSecond !== undefined) {
      const second = Math.floor(nowMs / 1_000);
      this.advance(second);
      // Requests still outstanding at the end count in the final second too.
      this.recordLevel(this.lastSecond === undefined ? second : Math.max(second, this.lastSecond));
    }
    return {
      devices: this.devices.map(device => ({ ...device })),
      endpoints: Object.fromEntries(this.endpoints),
      preflightRequests: this.preflightRequests,
      cancelReasons: Object.fromEntries(this.cancelReasons),
      inFlightBySecond: Object.fromEntries(
        [...this.inFlightBySecond].map(([second, peak]) => [String(second), peak])
      ),
    };
  }
}

/** The browser's reason for ending a request, reduced to a stable label. */
export function cancelReason(event: {
  canceled?: boolean;
  errorText?: string;
  blockedReason?: string;
}): string {
  if (event.blockedReason) return `blocked: ${event.blockedReason}`;
  if (event.canceled) return 'cancelled by the page';
  const text = (event.errorText ?? '').replace(/^net::/, '').slice(0, 60);
  return text ? `network: ${text}` : 'network: unknown';
}

function sumRecords(records: readonly Readonly<Record<string, number>>[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const record of records) {
    for (const [key, value] of Object.entries(record)) total[key] = (total[key] ?? 0) + value;
  }
  return total;
}

/**
 * Shards run on different machines at the same wall-clock seconds, so same-second
 * peaks add. Each peak may fall at a different moment inside its second, so the sum
 * is an upper bound on true concurrency, not a measurement of it.
 */
export function mergeRequestTraffic(
  parts: readonly (RequestTrafficObservation | undefined)[]
): RequestTrafficObservation | undefined {
  // A shard that recorded nothing leaves the merge absent: missing is not zero.
  if (parts.length === 0 || parts.some(part => part === undefined)) return undefined;
  const all = parts as readonly RequestTrafficObservation[];
  return {
    devices: all.flatMap(part => [...part.devices]),
    endpoints: sumRecords(all.map(part => part.endpoints)),
    preflightRequests: all.reduce((sum, part) => sum + part.preflightRequests, 0),
    cancelReasons: sumRecords(all.map(part => part.cancelReasons)),
    inFlightBySecond: sumRecords(all.map(part => part.inFlightBySecond)),
  };
}

function nearestRank(values: readonly number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function spread(values: readonly number[]): string {
  if (values.length === 0) return 'n/a';
  return `${nearestRank(values, 0.5)} / ${nearestRank(values, 0.95)} / ${Math.max(...values)}`;
}

/** Markdown for the evidence report. Always present, with what is and is not measured. */
export function renderRequestTraffic(traffic: RequestTrafficObservation | undefined): string {
  if (!traffic)
    return '- Browser request traffic: missing (one or more shards unavailable). Device, endpoint, preflight, in-flight and cancellation counts are unavailable.';
  const devices = traffic.devices;
  const apiTotal = devices.reduce((sum, device) => sum + device.apiRequests, 0);
  const fleetPeak = Math.max(0, ...Object.values(traffic.inFlightBySecond));
  const endpoints = Object.entries(traffic.endpoints).sort((a, b) => b[1] - a[1]);
  const cancels = Object.entries(traffic.cancelReasons).sort((a, b) => b[1] - a[1]);
  return [
    `- Browser devices observed: ${devices.length}; API requests ${apiTotal}; CORS preflights excluded: ${traffic.preflightRequests} (all measured)`,
    `- API requests per device, median / p95 / max: ${spread(devices.map(d => d.apiRequests))}`,
    `- API requests in each device's first minute, median / p95 / max (budget target: under 60): ${spread(devices.map(d => d.firstMinuteApiRequests))}`,
    `- Peak in-flight API requests per device, median / p95 / max: ${spread(devices.map(d => d.maxInFlight))}`,
    `- Peak in-flight API requests across all browsers in one second: at most ${fleetPeak} (upper bound: per-shard peaks within the same second are summed; API readers are not included)`,
    `- Browser cancellations by reason: ${cancels.length === 0 ? 'none' : cancels.map(([reason, count]) => `${reason} ${count}`).join('; ')}`,
    '- Not measured here (read from Supabase logs after the run): server 504s, statement cancellations, connection-acquisition failures, requests waiting for a pooled connection',
    '',
    '| Endpoint | Requests | Share |',
    '| --- | --- | --- |',
    ...endpoints.map(
      ([name, count]) =>
        `| ${name} | ${count} | ${apiTotal > 0 ? Math.round((count / apiTotal) * 1000) / 10 : 0}% |`
    ),
  ].join('\n');
}

/** Step-summary rows for the request budget and concurrency, or one row saying it is missing. */
export function requestTrafficSummaryRows(
  traffic: RequestTrafficObservation | undefined
): string[] {
  if (!traffic)
    return ['| Browser API requests per device, first minute / peak in flight | missing |'];
  const firstMinute = traffic.devices.map(device => device.firstMinuteApiRequests);
  const inFlight = traffic.devices.map(device => device.maxInFlight);
  const fleetPeak = Math.max(0, ...Object.values(traffic.inFlightBySecond));
  return [
    `| API requests in a device's first minute, median / p95 / max | ${spread(firstMinute)} |`,
    `| In-flight API requests, per device p95 / all browsers peak (upper bound) | ${inFlight.length > 0 ? nearestRank(inFlight, 0.95) : 'n/a'} / ${fleetPeak} |`,
  ];
}
