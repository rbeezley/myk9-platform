import { currentCalendarDate } from '@/features/_shared/isDayOfShowEntry';
import { isEarlyDiscountOver } from '@/features/_shared/earlyDiscountPrice';
import { getTrialTimezone } from '@/features/registries';
import { supabase } from '@/lib/supabase';
import { logger } from '@/services/LoggingService';

import { CART_ITEM_SELECT } from './cartStore.helpers';
import type { CartItemWithDetails, EntryCartItemInsert } from './cartStore.types';

export interface RecoverableEntryRow {
  id: string;
  class_id: string | null;
  dog_id: string | null;
  handler_id: string | null;
  entry_fee: number | string | null;
  jump_height: string | null;
  special_requests: string | null;
  class_entry_fee: number | string | null;
  show_pre_entry_fee: number | string | null;
  show_day_of_show_fee: number | string | null;
  show_start_date: string | null;
  /** shows.early_discount_ends_on (MYK9-3098); null or absent = no discount date. */
  show_early_discount_ends_on?: string | null | undefined;
  /**
   * IANA zone of the show's first trial (MYK9-1198). "Show day" is decided in
   * the show's zone; absent or invalid falls back to America/New_York, the same
   * default `submit_show_entries` and `stripe-checkout` use.
   */
  show_timezone?: string | null | undefined;
}

interface ShowTrialZoneRow {
  id: string;
  date: string | null;
  timezone: string | null;
}

/**
 * The show's zone is its FIRST trial's, ordered as the server orders it
 * (`ORDER BY t.date NULLS LAST, t.id` in `submit_show_entries`).
 */
const firstTrialTimezone = (trials: ShowTrialZoneRow[] | null | undefined): string | null => {
  const [first] = [...(trials ?? [])].sort((a, b) => {
    if (a.date !== b.date) {
      if (a.date == null) return 1;
      if (b.date == null) return -1;
      return a.date < b.date ? -1 : 1;
    }
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  return first?.timezone ?? null;
};

export const RECOVERABLE_ENTRY_STATUSES = [
  'pending',
  'submitted',
  'pending-payment',
  'confirmed',
  'moved',
] as const;

const parseFeeDollars = (value: number | string | null): number | null => {
  if (value == null) return null;
  const parsed =
    typeof value === 'number' ? value : Number.parseFloat(String(value).replace(/[$,]/g, ''));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

const getNormalEntryFeeCents = (entry: RecoverableEntryRow): number => {
  const preEntryFee = parseFeeDollars(entry.show_pre_entry_fee);
  const dayOfShowFee = parseFeeDollars(entry.show_day_of_show_fee);
  const showStartDate = entry.show_start_date?.slice(0, 10);
  // MYK9-1198: the fee switches at midnight where the show is held, the same
  // for every exhibitor whatever their device zone.
  const showZone = getTrialTimezone({ timezone: entry.show_timezone });
  const todayInShowZone = currentCalendarDate(new Date(), showZone);

  // MYK9-3098: after the early-entry discount ends, the day-of price, as stripe-checkout
  // (authoritativeFee.ts) and private.price_entry_fee charge it.
  const dayOfTier =
    Boolean(showStartDate && todayInShowZone >= showStartDate) ||
    isEarlyDiscountOver(
      { earlyDiscountEndsOn: entry.show_early_discount_ends_on, timeZone: showZone },
      preEntryFee,
      dayOfShowFee
    );
  const classFee = parseFeeDollars(entry.class_entry_fee);

  // MYK9-1931: a class's own fee (above 0) wins, plus the show's day-of surcharge on the
  // day; the same rule as `stripe-checkout` (authoritativeFee.ts) and price_entry_fee.
  if (classFee != null && classFee > 0) {
    const surchargeCents =
      dayOfTier && dayOfShowFee != null && preEntryFee != null && dayOfShowFee > preEntryFee
        ? Math.round(dayOfShowFee * 100) - Math.round(preEntryFee * 100)
        : 0;
    return Math.round(classFee * 100) + surchargeCents;
  }
  // A day-of fee of 0 is "no day-of tier", never a $0 price (MYK9-1931, price_entry_fee).
  if (dayOfTier && dayOfShowFee != null && dayOfShowFee > 0) {
    return Math.round(dayOfShowFee * 100);
  }
  if (preEntryFee != null) return Math.round(preEntryFee * 100);

  // No fee anywhere: $0, as price_entry_fee and stripe-checkout price it (MYK9-1931).
  return 0;
};

/**
 * A Finish Payment line settles an entry whose fee was FROZEN at creation, so the
 * line is quoted at that stored `entry_fee` (MYK9-879): a later change to the
 * show's fees or junior tier never re-prices it, and a junior or desk-discounted
 * entry comes back at the amount it was created at. Only a row with no positive
 * stored fee (a zero move-up destination, a NULL) falls back to the tiers, the
 * same rule `stripe-checkout` applies.
 */
export const getAuthoritativeEntryFeeCents = (entry: RecoverableEntryRow): number => {
  const frozen = parseFeeDollars(entry.entry_fee);
  if (frozen != null && frozen > 0) return Math.round(frozen * 100);
  return getNormalEntryFeeCents(entry);
};

/**
 * A recovery read or write that FAILED, as distinct from one that found nothing
 * eligible (MYK9-873). Only a successful answer may become an "entries were left
 * out" notice; a failure is a retryable error.
 */
export type RecoveryOutcome<T> = { ok: true; value: T } | { ok: false };

const ok = <T>(value: T): RecoveryOutcome<T> => ({ ok: true, value });
const FAILED = { ok: false } as const;

/** Shown when the payment-link lookup or rebuild fails; the exhibitor can retry. */
export const RECOVERY_FAILED_MESSAGE =
  'We could not check the entries in your payment link. Please restart the app to try again.';

export const findRecoverableEntries = async ({
  showId,
  exhibitorId,
  entryIds,
}: {
  showId: string;
  exhibitorId: string;
  entryIds: string[];
}): Promise<RecoveryOutcome<RecoverableEntryRow[]>> => {
  const explicitEntryIds = Array.from(new Set(entryIds.filter(Boolean)));
  if (explicitEntryIds.length === 0) return ok([]);

  const { data: profile, error: profileError } = await supabase
    .from('exhibitor_profiles')
    .select('person_id')
    .eq('id', exhibitorId)
    .maybeSingle();

  if (profileError) {
    logger.error(
      'Error loading exact cart recovery profile',
      'cartStore',
      { exhibitorId },
      profileError
    );
    return FAILED;
  }
  // No person behind the profile: nothing of theirs can be recovered.
  if (!profile?.person_id) return ok([]);

  const { data: dogs, error: dogsError } = await supabase
    .from('dogs')
    .select('id')
    .or(`owner_id.eq.${profile.person_id},co_owner_id.eq.${profile.person_id}`);

  if (dogsError) {
    logger.error('Error loading exact cart recovery dogs', 'cartStore', { exhibitorId }, dogsError);
    return FAILED;
  }

  const dogIds = (dogs || []).map(dog => dog.id);
  if (dogIds.length === 0) return ok([]);

  const { data: entries, error: entriesError } = await supabase
    .from('entries')
    .select(
      `id, class_id, dog_id, handler_id, entry_fee, jump_height, special_requests,
       class:classes(entry_fee), show:shows(pre_entry_fee, day_of_show_fee, start_date, early_discount_ends_on, trials(id, date, timezone))`
    )
    .in('id', explicitEntryIds)
    .eq('show_id', showId)
    .eq('payment_status', 'pending')
    // Keep this aligned with entries_entry_status_check; UI "accepted" maps to DB "confirmed".
    // A moved-up source remains the money-bearing row. It is intentionally
    // recoverable by its explicit id even though normal cart discovery never
    // offers terminal/moved rows.
    .in('entry_status', RECOVERABLE_ENTRY_STATUSES)
    .is('deleted_at', null)
    .in('dog_id', dogIds);

  if (entriesError) {
    logger.error(
      'Error loading exact pending entries for cart recovery',
      'cartStore',
      { exhibitorId, showId },
      entriesError
    );
    return FAILED;
  }

  return ok(
    (entries || []).map(entry => {
      const classRow = Array.isArray(entry.class) ? entry.class[0] : entry.class;
      const showRow = Array.isArray(entry.show) ? entry.show[0] : entry.show;
      return {
        ...entry,
        class_entry_fee: classRow?.entry_fee ?? null,
        show_pre_entry_fee: showRow?.pre_entry_fee ?? null,
        show_day_of_show_fee: showRow?.day_of_show_fee ?? null,
        show_start_date: showRow?.start_date ?? null,
        show_early_discount_ends_on: showRow?.early_discount_ends_on ?? null,
        show_timezone: firstTrialTimezone(showRow?.trials),
      } as RecoverableEntryRow;
    })
  );
};

export const loadCartItemsByCartId = async (cartId: string): Promise<CartItemWithDetails[]> => {
  const { data, error } = await supabase
    .from('entry_cart_items')
    .select(CART_ITEM_SELECT)
    .eq('cart_id', cartId);

  if (error) {
    logger.error('Error loading cart items', 'cartStore', { cartId }, error);
    throw error;
  }

  return (data || []) as CartItemWithDetails[];
};

export const recoverCartItemsFromEntryIds = async ({
  cartId,
  showId,
  exhibitorId,
  entryIds,
  recoverableEntries,
}: {
  cartId: string;
  showId: string;
  exhibitorId: string;
  entryIds: string[];
  recoverableEntries?: RecoverableEntryRow[];
}): Promise<RecoveryOutcome<CartItemWithDetails[]>> => {
  let entries = recoverableEntries;
  if (!entries) {
    const lookup = await findRecoverableEntries({ showId, exhibitorId, entryIds });
    if (!lookup.ok) return FAILED;
    entries = lookup.value;
  }

  const itemInserts: EntryCartItemInsert[] = entries
    .filter(entry => entry.class_id && entry.dog_id)
    .map(entry => ({
      cart_id: cartId,
      entry_id: entry.id,
      class_id: entry.class_id!,
      dog_id: entry.dog_id!,
      handler_id: entry.handler_id,
      entry_fee_cents: getAuthoritativeEntryFeeCents(entry),
      jump_height: entry.jump_height,
      special_requests: entry.special_requests,
    }));

  if (itemInserts.length === 0) return ok([]);

  const { error: upsertError } = await supabase.from('entry_cart_items').upsert(itemInserts, {
    onConflict: 'cart_id,dog_id,class_id',
    ignoreDuplicates: true,
  });

  if (upsertError) {
    logger.error('Error rebuilding exact cart items', 'cartStore', { cartId }, upsertError);
    return FAILED;
  }

  // The inserts derived the cart's totals and severed any open page (MYK9-2340).
  const recoveredItems = await loadCartItemsByCartId(cartId);

  return ok(recoveredItems);
};
