/**
 * MYK9-2399: the person's open waitlist places and unpaid carts, for the support summary. Both
 * belong to the person's exhibitor profile, which is keyed by their sign-in id. The site admin's
 * own row access reads them (entry_carts_policy, waitlist_entries_select); nothing here writes.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { FRESH, fetchPersonAuthUserId, summaryKey } from './usePersonSummary';

/** Open items are few; a person past this many still sees the first ones and a "more" line. */
export const OPEN_ITEMS_CAP = 50;

export interface SummaryWaitlistPlace {
  id: string;
  status: string;
  position: number | null;
  offerExpiresAt: string | null;
  className: string;
  trialDate: string | null;
  showId: string | null;
  showName: string;
  dogName: string;
}

export interface SummaryCart {
  id: string;
  showId: string | null;
  showName: string;
  totalCents: number;
  itemCount: number;
  expiresAt: string | null;
  checkoutStarted: boolean;
  updatedAt: string;
}

export interface PersonOpenItems {
  hasAccount: boolean;
  waitlist: SummaryWaitlistPlace[];
  carts: SummaryCart[];
}

interface WaitlistRow {
  id: string;
  status: string;
  position: number | null;
  offer_expires_at: string | null;
  classes: {
    name: string | null;
    trials: { date: string | null; shows: { id: string; name: string } | null } | null;
  } | null;
  dogs: { name: string | null; call_name: string | null } | null;
}

interface CartRow {
  id: string;
  total_cents: number | null;
  expires_at: string | null;
  stripe_checkout_session_id: string | null;
  updated_at: string;
  show: { id: string; name: string } | null;
  entry_cart_items: { count: number }[] | null;
}

export function toWaitlistPlace(row: WaitlistRow): SummaryWaitlistPlace {
  const show = row.classes?.trials?.shows ?? null;
  return {
    id: row.id,
    status: row.status,
    position: row.position,
    offerExpiresAt: row.offer_expires_at,
    className: row.classes?.name || 'Unnamed class',
    trialDate: row.classes?.trials?.date ?? null,
    showId: show?.id ?? null,
    showName: show?.name ?? 'Unknown show',
    dogName: row.dogs?.call_name || row.dogs?.name || 'Unnamed dog',
  };
}

export function toCart(row: CartRow): SummaryCart {
  return {
    id: row.id,
    showId: row.show?.id ?? null,
    showName: row.show?.name ?? 'Unknown show',
    totalCents: row.total_cents ?? 0,
    itemCount: row.entry_cart_items?.[0]?.count ?? 0,
    expiresAt: row.expires_at,
    checkoutStarted: !!row.stripe_checkout_session_id,
    updatedAt: row.updated_at,
  };
}

/** Where the cart stands, in the words the exhibitor would use. */
export function cartState(cart: SummaryCart, now: Date = new Date()): string {
  if (cart.checkoutStarted) return 'checkout started, not paid';
  if (cart.expiresAt && new Date(cart.expiresAt) < now) return 'hold expired, not paid';
  return 'not paid';
}

export function usePersonOpenItems(personId: string) {
  return useQuery({
    queryKey: summaryKey(personId, 'open-items'),
    ...FRESH,
    queryFn: async (): Promise<PersonOpenItems> => {
      const authUserId = await fetchPersonAuthUserId(personId);
      if (!authUserId) return { hasAccount: false, waitlist: [], carts: [] };

      const { data: profile, error: profileError } = await supabase
        .from('exhibitor_profiles')
        .select('id')
        .eq('auth_user_id', authUserId)
        .maybeSingle();
      if (profileError) throw new Error(profileError.message);
      // Signed in but never entered: no profile, so nothing can be waiting or in a cart.
      if (!profile) return { hasAccount: true, waitlist: [], carts: [] };

      const [waitlist, carts] = await Promise.all([
        supabase
          .from('waitlist_entries')
          .select(
            'id, status, position, offer_expires_at, classes ( name, trials ( date, shows ( id, name ) ) ), dogs ( name, call_name )'
          )
          .eq('exhibitor_id', profile.id)
          .in('status', ['waiting', 'offered'])
          .order('created_at', { ascending: false })
          .limit(OPEN_ITEMS_CAP),
        supabase
          .from('entry_carts')
          .select(
            'id, total_cents, expires_at, stripe_checkout_session_id, updated_at, show:shows ( id, name ), entry_cart_items ( count )'
          )
          .eq('exhibitor_id', profile.id)
          .eq('status', 'active')
          .order('updated_at', { ascending: false })
          .limit(OPEN_ITEMS_CAP),
      ]);
      if (waitlist.error) throw new Error(waitlist.error.message);
      if (carts.error) throw new Error(carts.error.message);
      return {
        hasAccount: true,
        waitlist: (waitlist.data as unknown as WaitlistRow[]).map(toWaitlistPlace),
        carts: (carts.data as unknown as CartRow[]).map(toCart),
      };
    },
  });
}
