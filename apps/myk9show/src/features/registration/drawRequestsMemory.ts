/**
 * MYK9-3072: whether this device knows the exhibitor has random-draw requests. Set when one is
 * filed and whenever My Shows reads some; cleared when a read finds none. My Shows uses it to say
 * "couldn't load your draw entries" on a failed read instead of hiding them without a word.
 */
const rememberedKey = (exhibitorId: string) => `myk9.hasDrawRequests.${exhibitorId}`;

/** This device has seen draw requests for the exhibitor (or filed one), so a failed read is worth saying. */
export function rememberDrawRequests(exhibitorId: string, has: boolean): void {
  try {
    if (has) window.localStorage.setItem(rememberedKey(exhibitorId), '1');
    else window.localStorage.removeItem(rememberedKey(exhibitorId));
  } catch {
    // Storage blocked: a failed read then hides the card, as before.
  }
}

export function remembersDrawRequests(exhibitorId: string): boolean {
  try {
    return window.localStorage.getItem(rememberedKey(exhibitorId)) === '1';
  } catch {
    return false;
  }
}
