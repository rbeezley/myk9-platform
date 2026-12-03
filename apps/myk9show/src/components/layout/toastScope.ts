/**
 * A toast with no timer (`duration: Infinity`) is waiting for the person to choose (Try again,
 * Keep mine, Reload) and survives a page change. A no-timer notice that belongs to one page
 * opts back into the page-change sweep with an id starting with this prefix (MYK9-2702).
 */
export const PAGE_SCOPED_TOAST_ID_PREFIX = 'page:';

export function survivesPageChange(t: {
  id: string | number;
  duration?: number | undefined;
}): boolean {
  if (t.duration !== Infinity) return false;
  return !(typeof t.id === 'string' && t.id.startsWith(PAGE_SCOPED_TOAST_ID_PREFIX));
}
