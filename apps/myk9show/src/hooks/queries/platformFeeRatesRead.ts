import { supabase } from '@/lib/supabase';
import { normalizePlatformFeeRates, type PlatformFeeRates } from '@/store/cartStore.helpers';

const MAX_FEE_PERCENT = 20;

/**
 * The one read of the `platform_settings` fee rates. Its own file so the signed-out landing page
 * can load it on demand and keep the database client out of its startup file (MYK9-2584);
 * `platformFeeRatesQuery.ts` holds the query options without this import.
 */
export async function readPlatformFeeRates(): Promise<PlatformFeeRates | null> {
  // MYK9-229 — this query runs SIGNED OUT on /fees, where anon holds a
  // COLUMN-level grant on exactly these three columns and no table-level
  // SELECT (migration 20260823160000). PostgREST fails a request that
  // touches any other column with 403 AND AN EMPTY BODY, and that includes
  // columns referenced only in a filter — the old `.eq('id', true)` needed
  // SELECT on `id` and would have 403'd every anon read. `platform_settings`
  // is a singleton (id boolean PK with CHECK (id)), so `.limit(1)` is
  // equivalent and touches nothing.
  //
  // Narrowed for BOTH roles rather than split into two paths: one query
  // means the signed-out path is the one that is exercised everywhere, so
  // it cannot rot. Signed-in callers lose nothing — they never read the
  // other columns here either.
  //
  // React Query masks a 403 here as a retry, and on an unfocused tab
  // `canContinue()` is false so it parks at fetchStatus:'paused' forever.
  // It presents as an offline bug. It is not one.
  const { data, error } = await supabase
    .from('platform_settings')
    .select('platform_fee_percent, platform_fee_flat_cents, platform_fee_min_cents')
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  // numeric(5,2) may arrive as a string from PostgREST; coerce + bounds-check.
  const raw: unknown = data?.platform_fee_percent;
  const parsed = typeof raw === 'string' ? Number(raw) : raw;
  if (
    typeof parsed !== 'number' ||
    !Number.isFinite(parsed) ||
    parsed < 0 ||
    parsed > MAX_FEE_PERCENT
  ) {
    // Absent row or a percent outside the allowed range: we did not read
    // usable rates. null, not the default — each caller decides what to do
    // about it. The percent is the gate because it is the only column that
    // has ever been required.
    //
    // Precisely what this does and does not guarantee: for a row whose
    // percent is IN range, flat/min go through the same
    // `normalizePlatformFeeRates` the server uses, so a nonsense stored
    // flat/min lands on the same clamped number on both sides. It is NOT a
    // guarantee for an out-of-range PERCENT — that discards the whole read
    // here while the server clamps and keeps charging, so the two would
    // differ. The CHECK constraint on platform_fee_percent (0–20) makes
    // that state unreachable through the database, which is why it is
    // acceptable rather than handled.
    return null;
  }
  return normalizePlatformFeeRates({
    percent: parsed,
    flatCents: Number(data?.platform_fee_flat_cents ?? 0),
    minCents: Number(data?.platform_fee_min_cents ?? 0),
  });
}
