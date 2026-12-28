import type { ShowTabId } from '@/routes/showManagementSections';

/**
 * The class a secretary is working on rides in the URL, and each class-aware show tab spells it
 * differently: Show Desk `focus`, Entry Forms `class`. Switching tabs copies it across so the tab
 * opens on the same class instead of its own default (MYK9-1996). Only the class travels; every
 * other param is the departing tab's own. Finish lists no classes (MYK9-2693), so none rides there.
 *
 * Show Desk also writes `focus` for the class it opens by default, so from there a class travels
 * only when `pick` (the secretary's own click) names it too: a default must not filter Entry Forms
 * to a class nobody chose (MYK9-3687). A class arriving on Show Desk was chosen, so it gets both.
 */
const CLASS_PARAM: Partial<Record<ShowTabId, string>> = {
  overview: 'focus',
  entries: 'class',
};

/** The one class the departing tab has selected, or null (none, or Entry Forms filtered to several). */
export function selectedClassOnTab(tab: ShowTabId, search: string): string | null {
  const param = CLASS_PARAM[tab];
  if (!param) return null;
  const params = new URLSearchParams(search);
  const value = params.get(param)?.trim();
  if (!value) return null;
  if (tab === 'overview' && params.get('pick')?.trim() !== value) return null;
  const ids = value.split(',').filter(Boolean);
  return ids.length === 1 ? (ids[0] ?? null) : null;
}

/** The query string (with its `?`, or empty) for `to` when leaving `from` with `search`. */
export function carriedClassSearch(from: ShowTabId, to: ShowTabId, search: string): string {
  const param = CLASS_PARAM[to];
  const classId = selectedClassOnTab(from, search);
  if (!param || !classId) return '';
  const next = new URLSearchParams({ [param]: classId });
  if (to === 'overview') next.set('pick', classId);
  return `?${next.toString()}`;
}
