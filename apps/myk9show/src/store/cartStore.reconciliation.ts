import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import {
  classReEntryReason,
  getClassReEntryBlock,
  strongestClassReEntryBlock,
  type BlockingReEntry,
} from '@/services/entryDisplay/classReEntry';
import { entryHoldsDogInClass } from '@/utils/changeClassTargets';
import { dropItemsInClosedClasses, type ClosedClassDropResult } from './cartStore.classClosure';
import type { CartItemWithDetails, DroppedCartItem } from './cartStore.types';

interface ExistingEntryCartMatch {
  id: string;
  dog_id: string | null;
  class_id: string | null;
  payment_status: string | null;
  entry_status: string | null;
  check_in_status: string | null;
}

interface ReconcileCartItemsParams {
  cartId: string;
  showId: string;
  items: CartItemWithDetails[];
}

/** An unpaid declined or lapsed offer is nobody's payment to finish (MYK9-3749). */
function isAwaitingPayment(entry: ExistingEntryCartMatch): boolean {
  return (
    entry.payment_status === 'pending' &&
    entry.entry_status !== 'not_accepted' &&
    entry.entry_status !== 'promotion-expired'
  );
}

/**
 * Why a cart line must be dropped, or null to keep it.
 *
 * 1. A Finish Payment line names its entry (`entryId`): that entry alone keeps it
 *    while it awaits payment, whatever else the dog has in the class.
 * 2. Otherwise the live rows decide, and only with none do the ended ones: a row
 *    awaiting payment keeps the line, a moved-up source included.
 * 3. Otherwise the re-entry rule the wizard's class step reads, so a class the
 *    step offers is never one removed here.
 */
function blockForCartLine(
  entryId: string | null | undefined,
  matches: readonly ExistingEntryCartMatch[]
): BlockingReEntry | null {
  if (matches.some(entry => entry.id === entryId && isAwaitingPayment(entry))) return null;

  const live = matches.filter(entryHoldsDogInClass);
  if ((live.length ? live : matches).some(isAwaitingPayment)) return null;

  return strongestClassReEntryBlock(
    matches.map(entry => getClassReEntryBlock(entry.entry_status, entry.check_in_status))
  );
}

export async function reconcileCartItemsAgainstExistingEntries({
  cartId,
  showId,
  items,
}: ReconcileCartItemsParams): Promise<ClosedClassDropResult> {
  const dogIds = Array.from(new Set(items.map(item => item.dog_id).filter(Boolean)));
  const classIds = Array.from(new Set(items.map(item => item.class_id).filter(Boolean)));

  if (dogIds.length === 0 || classIds.length === 0) return { items, dropped: [] };

  const { data, error } = await supabase
    .from('entries')
    .select('id, dog_id, class_id, payment_status, entry_status, check_in_status')
    .eq('show_id', showId)
    .is('deleted_at', null)
    .in('dog_id', dogIds)
    .in('class_id', classIds);

  if (error) {
    logger.error(
      'Error loading existing entries for cart reconciliation',
      'cartStore',
      { cartId, showId },
      error
    );
    throw error;
  }

  const matchesByPair = new Map<string, ExistingEntryCartMatch[]>();
  for (const entry of (data || []) as ExistingEntryCartMatch[]) {
    if (!entry.dog_id || !entry.class_id) continue;
    const key = `${entry.dog_id}:${entry.class_id}`;
    const matches = matchesByPair.get(key);
    if (matches) {
      matches.push(entry);
    } else {
      matchesByPair.set(key, [entry]);
    }
  }

  if (matchesByPair.size === 0) return { items, dropped: [] };

  const blockByItemId = new Map<string, BlockingReEntry>();
  for (const item of items) {
    if (!item.dog_id || !item.class_id) continue;
    const matches = matchesByPair.get(`${item.dog_id}:${item.class_id}`);
    if (!matches) continue;
    const block = blockForCartLine(item.entry_id, matches);
    if (block) blockByItemId.set(item.id, block);
  }
  const staleItemIds = [...blockByItemId.keys()];

  if (staleItemIds.length === 0) return { items, dropped: [] };

  // MYK9-530 asked whether this prune can be a silent zero-row 204 under RLS,
  // leaving the DB row alive while the local list drops it. It cannot:
  // `entry_cart_items` carries a single FOR ALL policy whose USING expression
  // (`is_site_admin() OR cart_id IN (my carts)`) is the same expression that
  // gated the SELECT which produced `items` moments earlier in this same
  // session. Dog ownership (`get_my_person_id()`) appears only in WITH CHECK,
  // so it cannot gate a DELETE. Any row readable here is deletable here.
  const { error: deleteError } = await supabase
    .from('entry_cart_items')
    .delete()
    .in('id', staleItemIds);

  if (deleteError) {
    logger.error(
      'Error deleting stale cart items',
      'cartStore',
      { cartId, staleItemIds },
      deleteError
    );
    throw deleteError;
  }

  // The delete derived the cart's totals and severed any open page (MYK9-2340).
  const reconciledItems = items.filter(item => !staleItemIds.includes(item.id));

  const dropped: DroppedCartItem[] = items
    .filter(item => blockByItemId.has(item.id))
    .map(item => ({
      cartId,
      itemId: item.id,
      dogName: item.dog?.call_name || item.dog?.name || null,
      className: item.class?.name ?? null,
      reason: classReEntryReason(blockByItemId.get(item.id)!),
    }));

  return { items: reconciledItems, dropped };
}

/**
 * The cart's two load-time checks in order: lines the dog already has an entry
 * for (live or withdrawn), then lines in a class self-service can no longer
 * buy. Returns what is left and every removal with its reason, so no line
 * leaves the cart unexplained.
 */
export async function settleCartLines({
  cartId,
  showId,
  items,
}: ReconcileCartItemsParams): Promise<ClosedClassDropResult> {
  const reconciled = await reconcileCartItemsAgainstExistingEntries({ cartId, showId, items });
  const closure = await dropItemsInClosedClasses({ cartId, items: reconciled.items });
  return { items: closure.items, dropped: [...reconciled.dropped, ...closure.dropped] };
}
