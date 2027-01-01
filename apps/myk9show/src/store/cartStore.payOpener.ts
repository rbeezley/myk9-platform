/**
 * Pay's cart opener, wired to the store (MYK9-3892). The decision lives in
 * `reuseOpenCartOrEnsure`; this only supplies the store's cart, the one-row
 * hold read and the full opener it falls back to.
 */
import { supabase } from '@/lib/supabase';
import { useCartStore } from './cartStore';
import { reuseOpenCartOrEnsure } from './cartStore.ensureCart';
import type { EnsureCartResult } from './cartStore.types';

export function openCartForPay(showId: string, exhibitorId: string): Promise<EnsureCartResult> {
  return reuseOpenCartOrEnsure(showId, exhibitorId, {
    currentCart: () => useCartStore.getState().cart,
    readCartHold: cartId =>
      supabase
        .from('entry_carts')
        .select('status, expires_at, stripe_checkout_session_id')
        .eq('id', cartId)
        .maybeSingle(),
    ensureCart: (showIdArg, exhibitorIdArg) =>
      useCartStore.getState().ensureCart(showIdArg, exhibitorIdArg),
  });
}
