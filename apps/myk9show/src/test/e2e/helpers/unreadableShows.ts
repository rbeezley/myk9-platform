import type { BrowserContext } from '@playwright/test';

/** As many as My Entries saves for offline use at once, so they can fill every slot. */
export const UNREADABLE_SHOWS = 6;

/**
 * Add entries in shows the account cannot read (deleted or draft: null `show` and `class` embeds)
 * to the My Entries account read, the shape production's demo account has (MYK9-3357). The seed
 * has none, so the offline save never had to choose between them and the published shows.
 *
 * Returns a count of the reads that got the extra rows. The caller asserts it is non-zero: a route
 * that stopped matching would otherwise leave the spec passing without the case it is for.
 */
export async function addUnreadableShows(context: BrowserContext): Promise<() => number> {
  let added = 0;
  await context.route(/\/rest\/v1\/view_authenticated_entry_results(\?|$)/, async route => {
    // Only the account's own-entries read: other reads of this view must not satisfy the count.
    const ownRead = new URL(route.request().url()).searchParams.get('is_own_entry') === 'eq.true';
    if (route.request().method() !== 'GET' || !ownRead) return route.fallback();
    const response = await route.fetch();
    const rows: unknown = await response.json();
    // Only a short (last) page, and ahead of its rows: the read pages by its last row's cursor.
    if (!Array.isArray(rows) || rows.length === 0 || rows.length >= 1000) {
      return route.fulfill({ response });
    }
    const template = rows[0] as Record<string, unknown>;
    const extra = Array.from({ length: UNREADABLE_SHOWS }, (_, index) => {
      const id = (group: string) => `00000000-0000-4000-${group}-00000000000${index}`;
      return {
        ...template,
        id: id('8001'),
        show_id: id('8002'),
        class_id: id('8003'),
        registration_id: null,
        show: null,
        class: null,
      };
    });
    added += 1;
    await route.fulfill({ response, json: [...extra, ...rows] });
  });
  return () => added;
}
