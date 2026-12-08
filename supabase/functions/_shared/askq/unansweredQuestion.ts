const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ROUTE_LENGTH = 120;

/**
 * The page the asker was on, safe to store: path only, every id segment (uuid or number) replaced
 * with `:id`. Returns null for anything that is not a path.
 */
export function normalizeAskQRoute(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const path = value.split(/[?#]/)[0]?.trim() ?? '';
  if (!path.startsWith('/')) return null;
  const normalized = path
    .split('/')
    .map(segment => (UUID_SEGMENT.test(segment) || /^\d+$/.test(segment) ? ':id' : segment))
    .join('/')
    .slice(0, MAX_ROUTE_LENGTH);
  return normalized.length > 0 ? normalized : null;
}

/** The row ask-myk9show stores when the guides could not answer. Question text and route only. */
export function buildUnansweredQuestionRow(
  message: string,
  route: unknown
): { question: string; route: string | null } {
  return { question: message.trim().slice(0, 2000), route: normalizeAskQRoute(route) };
}
