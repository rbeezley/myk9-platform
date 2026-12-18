/**
 * MYK9-3224: which scheduling class a Supabase request belongs to (docs/plan-request-scheduler.md).
 *
 * `critical` and `other` are never queued: every write, every non-read RPC, auth, storage and
 * edge-function call. The four read classes are ranked, screen first. A write can never be
 * downgraded by a tag: the method and path decide whether a request is a read at all.
 */
import { isDeadlinedRead } from '../readDeadlineFetch';

export const READ_CLASSES = ['screen', 'live', 'background', 'telemetry'] as const;
export type ReadClass = (typeof READ_CLASSES)[number];
export type RequestClass = ReadClass | 'critical' | 'other';
export const REQUEST_CLASSES: readonly RequestClass[] = [...READ_CLASSES, 'critical', 'other'];

/** Set by call sites with `.setHeader`; the scheduler removes it before the request is sent. */
export const PRIORITY_HEADER = 'x-myk9-priority';

export type Lane = 'screen' | 'background';
export const laneOf = (cls: ReadClass): Lane =>
  cls === 'screen' || cls === 'live' ? 'screen' : 'background';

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
  // Not a deadlined read means a write or a non-read RPC: critical, whatever the tag says.
  if (!isDeadlinedRead(input, init)) return { cls: 'critical', init: cleaned };
  return { cls: isReadClass(tag) ? tag : 'screen', init: cleaned };
}
