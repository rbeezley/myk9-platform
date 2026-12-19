/** Link that opens one Show Desk tool panel (`?tool=<id>`), the same ids the Show tools menu uses. */
export function getShowToolHref(showId: string, toolId: string): string {
  return `/shows/${encodeURIComponent(showId)}?tool=${encodeURIComponent(toolId)}`;
}
