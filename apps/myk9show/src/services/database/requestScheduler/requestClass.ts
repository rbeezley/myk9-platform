/**
 * MYK9-3224: which scheduling class a Supabase request belongs to (docs/plan-request-scheduler.md).
 *
 * `critical` and `other` are never queued: every write, every non-read RPC, auth, storage and
 * edge-function call. The five read classes are ranked: `first` (see `asLeadRead`), then screen. A write can never be
 * downgraded by a tag: the method and path decide whether a request is a read at all.
 */
import { isDeadlinedRead } from '../readDeadlineFetch';

export const READ_CLASSES = ['first', 'screen', 'live', 'background', 'telemetry'] as const;
export type ReadClass = (typeof READ_CLASSES)[number];
export type RequestClass = ReadClass | 'critical' | 'other';
export const REQUEST_CLASSES: readonly RequestClass[] = [...READ_CLASSES, 'critical', 'other'];

/** Set by call sites with `.setHeader`; the scheduler removes it before the request is sent. */
export const PRIORITY_HEADER = 'x-myk9-priority';

export type Lane = 'screen' | 'background';
export const laneOf = (cls: ReadClass): Lane =>
  cls === 'first' || cls === 'screen' || cls === 'live' ? 'screen' : 'background';

const isReadClass = (value: string | null): value is ReadClass =>
  READ_CLASSES.includes(value as ReadClass);

type Input = RequestInfo | URL;

function pathnameOf(input: Input): string {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  try {
    return new URL(url, 'http://localhost').pathname;
  } catch {
    return '';
  }
}

const RPC_PATH = '/rest/v1/rpc/';

/** The three reads that decide what the signed-in person may open; they never queue behind screen reads. */
const ACCESS_GATE_RPCS: ReadonlySet<string> = new Set([
  'get_user_permissions',
  'get_user_roles',
  'get_effective_permissions',
]);

export interface Classified {
  cls: RequestClass;
  /** `init` with the priority header removed (the same object when it was absent). */
  init: RequestInit | undefined;
}

export function classifyRequest(input: Input, init?: RequestInit): Classified {
  // A Request input carries its own headers; the tag is read from init only, as supabase-js
  // always passes a URL string. A tag on a Request object is ignored (read as screen).
  const headers = init?.headers ? new Headers(init.headers) : null;
  const tag = headers?.get(PRIORITY_HEADER) ?? null;
  let cleaned = init;
  if (headers && tag !== null) {
    headers.delete(PRIORITY_HEADER);
    cleaned = { ...init, headers };
  }
  const path = pathnameOf(input);
  if (path.startsWith('/auth/v1/')) return { cls: 'critical', init: cleaned };
  if (!path.startsWith('/rest/v1/')) return { cls: 'other', init: cleaned };
  // Never queued: with the backend unreachable the person waits on these before the app can say
  // "Working offline" and fall back to the saved permissions (MYK9-3272).
  if (path.startsWith(RPC_PATH) && ACCESS_GATE_RPCS.has(path.slice(RPC_PATH.length))) {
    return { cls: 'critical', init: cleaned };
  }
  // Not a deadlined read means a write or a non-read RPC: critical, whatever the tag says.
  if (!isDeadlinedRead(input, init)) return { cls: 'critical', init: cleaned };
  return { cls: isReadClass(tag) ? tag : 'screen', init: cleaned };
}
