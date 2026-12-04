/**
 * Print links are the only part of a class's paperwork that depends on the page's address
 * (MYK9-2751). The paperwork map and the rows projected from it are built once without a
 * `returnTo`, so picking a class or changing a filter only re-links them here, a string append per
 * link, instead of re-fingerprinting the paperwork and re-projecting every class's scores.
 */
import { withReturnTo } from './cockpitRoutes';
import type { SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

/** The same items, each print link coming back to `returnTo`. */
export function linkPaperwork(
  items: readonly SecretaryCockpitPaperwork[],
  returnTo: string
): readonly SecretaryCockpitPaperwork[] {
  if (!returnTo) return items;
  return items.map(item =>
    item.printHref ? { ...item, printHref: withReturnTo(item.printHref, returnTo) } : item
  );
}

/** `linkPaperwork` over a whole by-class map. */
export function linkPaperworkMap(
  byClassId: ReadonlyMap<string, readonly SecretaryCockpitPaperwork[]>,
  returnTo: string
): ReadonlyMap<string, readonly SecretaryCockpitPaperwork[]> {
  if (!returnTo) return byClassId;
  return new Map(
    Array.from(byClassId, ([classId, items]) => [classId, linkPaperwork(items, returnTo)] as const)
  );
}
