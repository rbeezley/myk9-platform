import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';
import {
  classReEntryReason,
  getClassReEntryBlock,
  strongestClassReEntryBlock,
} from '@/services/entryDisplay/classReEntry';
import { entryHoldsDogInClass } from '@/utils/changeClassTargets';
import { dropItemsInClosedClasses, type ClosedClassDropResult } from './cartStore.classClosure';
import { RECOVERABLE_ENTRY_STATUSES } from './cartStore.recovery';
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

const ENTRY_NOT_AWAITING_PAYMENT_REASON = 'This entry is no longer awaiting payment';

/** The rows cart recovery builds a Finish Payment line from. */
function isAwaitingPayment(entry: ExistingEntryCartMatch): boolean {
  return (
    entry.payment_status === 'pending' &&
    (RECOVERABLE_ENTRY_STATUSES as readonly string[]).includes(entry.entry_status ?? '')
  );
}

/**
 * A Finish Payment line names its entry: that entry alone decides, whatever else
 * the dog has in the class, because the payment is applied to it and nothing else.
 */
function dropReasonForNamedLine(entry: ExistingEntryCartMatch | undefined): string | null {
  if (entry && isAwaitingPayment(entry)) return null;

  const block = entry && getClassReEntryBlock(entry.entry_status, entry.check_in_status);
  return block === 'entered' || block === 'withdrawn'
    ? classReEntryReason(block)
    : ENTRY_NOT_AWAITING_PAYMENT_REASON;
}

/**
 * A new line names no entry, so the dog's rows in the class decide. Live rows
 * come first, ended ones only with none: a row awaiting payment keeps the line.
 * Otherwise the re-entry rule the wizard's class step reads, so a class the step
 * offers is never one removed here.
 */
function dropReasonForNewLine(matches: readonly ExistingEntryCartMatch[]): string | null {
  const live = matches.filter(entryHoldsDogInClass);
  const awaiting = (live.length ? live : matches).some(
    entry =>
      entry.payment_status === 'pending' &&
      entry.entry_status !== 'not_accepted' &&
      entry.entry_status !== 'promotion-expired'
  );
  if (awaiting) return null;

  const block = strongestClassReEntryBlock(
    matches.map(entry => getClassReEntryBlock(entry.entry_status, entry.check_in_status))
  );
  return block && classReEntryReason(block);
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

  const reasonByItemId = new Map<string, string>();
  for (const item of items) {
    if (!item.dog_id || !item.class_id) continue;
    const matches = matchesByPair.get(`${item.dog_id}:${item.class_id}`) ?? [];
    const reason = item.entry_id
      ? dropReasonForNamedLine(matches.find(entry => entry.id === item.entry_id))
      : dropReasonForNewLine(matches);
    if (reason) reasonByItemId.set(item.id, reason);
  }
  const staleItemIds = [...reasonByItemId.keys()];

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
    .filter(item => reasonByItemId.has(item.id))
    .map(item => ({
      cartId,
      itemId: item.id,
      dogName: item.dog?.call_name || item.dog?.name || null,
      className: item.class?.name ?? null,
      reason: reasonByItemId.get(item.id)!,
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
