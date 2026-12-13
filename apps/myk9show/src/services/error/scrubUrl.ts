/**
 * URL scrubbing for error reports (MYK9-2950).
 *
 * A page or request URL can carry sign-in tokens, invite codes or other private
 * values in its query, fragment or userinfo. Error reports keep only the route:
 * origin + path for absolute URLs, path alone for relative ones. This module has no
 * imports so the logger, the global error handler and the error boundary can all
 * share it without a cycle.
 */

const RELATIVE_BASE = 'https://relative.invalid';
const URL_IN_TEXT = /\b(?:(?:https?|wss?):\/\/|blob:https?:\/\/)[^\s"'<>)\]]+/gi;
const HAS_PATH = /^[a-z]+:\/\/[^/]+\/./i;
const POSITION_SUFFIX = /(?::\d+){1,2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPAQUE_SEGMENT = /^[A-Za-z0-9_-]{32,}$/;
const REFERRER_KEY = /^referr?er$/i;
const URL_KEY = /(url|href|uri|referrer|referer|location|filename)$/i;
const MAX_DEPTH = 6;

/** localStorage keys whose records were written before scrubbing existed. */
export const ERROR_BOUNDARY_LOGS_KEY = 'errorBoundaryLogs';
export const LOCAL_LOG_STORAGE_KEY = 'myk9show_logs';
export const AUDIT_ENTRIES_KEY = 'auditEntries';

function scrubPath(pathname: string): string {
  return pathname
    .split('/')
    .map(segment => (OPAQUE_SEGMENT.test(segment) && !UUID.test(segment) ? '[redacted]' : segment))
    .join('/');
}

/** Keep the route only: no query, fragment or credentials. Works for relative URLs. */
export function scrubUrl(raw: string): string {
  const value = raw.trim();
  if (!value) return value;
  if (/^(data|blob|javascript|mailto|tel):/i.test(value))
    return `${value.split(':')[0]}:[redacted]`;
  const isRelative = !/^[a-z][a-z0-9+.-]*:/i.test(value) && !value.startsWith('//');
  try {
    const url = new URL(value, RELATIVE_BASE);
    const path = scrubPath(url.pathname);
    if (isRelative) return value.startsWith('/') ? path : path.replace(/^\//, '');
    return url.origin === 'null' ? `${url.protocol}[redacted]` : `${url.origin}${path}`;
  } catch {
    return value.split(/[?#]/)[0] ?? '';
  }
}

/** Replace every absolute URL inside free text (messages, stack traces). */
export function scrubUrlsInText(text: string): string {
  return text.replace(URL_IN_TEXT, match => {
    // With a query or fragment, a trailing ":digits" may belong to the secret, so the
    // whole tail goes (stack line numbers on such URLs are lost, by design). Without
    // one, a trailing ":line:col" is peeled first so a token segment still matches.
    if (/[?#]/.test(match)) return scrubUrl(match);
    const suffix = POSITION_SUFFIX.exec(match)?.[0] ?? '';
    const base = suffix ? match.slice(0, -suffix.length) : match;
    return HAS_PATH.test(base) ? scrubUrl(base) + suffix : scrubUrl(match);
  });
}

/** Deep-copy a value with URL fields scrubbed fully and URLs inside other strings cleaned. */
export function scrubDeep<T>(value: T, key = '', depth = 0, seen = new WeakSet<object>()): T {
  if (typeof value === 'string') {
    // A bare path with a query or fragment ("/auth/callback?token_hash=…") is a URL too (MYK9-2949).
    const isUrl = URL_KEY.test(key) || (value.startsWith('/') && /[?#]/.test(value));
    return (isUrl ? scrubUrl(value) : scrubUrlsInText(value)) as T;
  }
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (depth >= MAX_DEPTH || seen.has(value)) return undefined as T;
  seen.add(value);
  try {
    return scrubContainer(value, key, depth, seen);
  } finally {
    seen.delete(value); // only ancestors count as cycles; a shared reference is fine
  }
}

function scrubContainer<T extends object>(
  value: T,
  key: string,
  depth: number,
  seen: WeakSet<object>
): T {
  if (value instanceof Error) {
    return {
      name: value.name,
      message: scrubUrlsInText(value.message),
      stack: value.stack ? scrubUrlsInText(value.stack) : undefined,
    } as T;
  }
  if (Array.isArray(value)) {
    return value.map(item => scrubDeep(item, key, depth + 1, seen)) as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    // Where a visitor came from can be a sign-in or recovery link: no report keeps it (MYK9-2949).
    if (REFERRER_KEY.test(k)) continue;
    out[k] = scrubDeep(v, k, depth + 1, seen);
  }
  return out as T;
}

/** Audit metadata keeps the route only: the page URL scrubbed, the referrer dropped (MYK9-2967). */
export function scrubAuditMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...metadata };
  delete rest.referrer;
  delete rest.referer;
  return typeof rest.url === 'string' ? { ...rest, url: scrubUrl(rest.url) } : rest;
}

/**
 * Cleans audit entries saved before MYK9-2967: scrubs metadata.url, drops metadata.referrer,
 * keeps every entry and every other field. Rewrites only on change.
 */
export function scrubStoredAuditEntries(storage: Pick<Storage, 'getItem' | 'setItem'>): void {
  try {
    const stored = storage.getItem(AUDIT_ENTRIES_KEY);
    if (!stored) return;
    const entries: unknown = JSON.parse(stored);
    if (!Array.isArray(entries)) return;
    const cleaned = entries.map((entry: unknown) => {
      const meta = (entry as { metadata?: unknown } | null)?.metadata;
      if (!meta || typeof meta !== 'object') return entry;
      return {
        ...(entry as object),
        metadata: scrubAuditMetadata(meta as Record<string, unknown>),
      };
    });
    const scrubbed = JSON.stringify(cleaned);
    if (scrubbed !== stored) storage.setItem(AUDIT_ENTRIES_KEY, scrubbed);
  } catch {
    // Unreadable or unavailable storage: nothing to scrub.
  }
}

/**
 * One-time cleanup of reports saved before scrubbing existed. Entries stay (offline
 * diagnostics are kept); only URLs inside them are cleaned. Rewrites only on change.
 */
export function scrubStoredErrorReports(storage: Pick<Storage, 'getItem' | 'setItem'>): void {
  scrubStoredAuditEntries(storage);
  for (const key of [ERROR_BOUNDARY_LOGS_KEY, LOCAL_LOG_STORAGE_KEY]) {
    try {
      const stored = storage.getItem(key);
      if (!stored) continue;
      const scrubbed = JSON.stringify(scrubDeep(JSON.parse(stored) as unknown));
      if (scrubbed !== stored) storage.setItem(key, scrubbed);
    } catch {
      // Unreadable or unavailable storage: nothing to scrub.
    }
  }
}
