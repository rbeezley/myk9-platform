import type { SupabaseClient } from '@supabase/supabase-js';
import { expect } from '@playwright/test';
import { TEST_USERS } from '../helpers/testUsers';
import { authUserId, exhibitorProfileId, must, ok } from '../secretary/waitlistJourneyFixture';

/**
 * Service-role setup, reads and teardown for `handlerClashCheckout.spec.ts` (MYK9-2760).
 *
 * The admin client comes from `waitlistAdmin()`, which refuses any Supabase URL that is not on
 * this machine, so every write here goes to the isolated Playwright Regression database only.
 */

export const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
/**
 * Trial 4 (...024) Buried Novice A. No seeded entry for any of the exhibitor's dogs, and the
 * trial carries no confirmed judge assignment, so judge-day capacity cannot mark it full.
 */
export const TRIAL_ID = 'dededede-0000-0000-0000-000000000024';
export const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000039';
/** Two dogs with one owner (exhibitor@myk9t.com): entering both in one class asks who handles. */
export const DOGS = {
  Willow: 'dededede-0000-0000-0000-000000000041',
  Ranger: 'dededede-0000-0000-0000-000000000042',
} as const;
export type ClashDogName = keyof typeof DOGS;

export interface JourneyEntry {
  id: string;
  dog_id: string;
  handler: string | null;
  handler_id: string | null;
  entry_status: string;
  payment_status: string;
}

/** The journey's entries: the two dogs in the one class, live rows only. */
export async function journeyEntries(admin: SupabaseClient): Promise<JourneyEntry[]> {
  return must(
    'read journey entries',
    admin
      .from('entries')
      .select('id, dog_id, handler, handler_id, entry_status, payment_status')
      .eq('class_id', CLASS_ID)
      .in('dog_id', Object.values(DOGS))
      .is('deleted_at', null)
  ) as Promise<JourneyEntry[]>;
}

/**
 * Starts from a clean slate: neither dog is entered in the class (a leftover would make the
 * wizard mark the chip "already entered" and no clash would be asked), and the exhibitor has no
 * unsubmitted cart for the show (the wizard would restore it and toggle selections).
 */
export async function prepareClashJourney(admin: SupabaseClient): Promise<void> {
  expect(
    await journeyEntries(admin),
    'the seed enters neither Willow nor Ranger in Buried Novice A'
  ).toEqual([]);
  await discardActiveCarts(admin);
}

async function discardActiveCarts(admin: SupabaseClient): Promise<void> {
  const profileId = await exhibitorProfileId(
    admin,
    await authUserId(admin, TEST_USERS.DEMO_EXHIBITOR.email)
  );
  await ok(
    'discard unsubmitted carts',
    admin
      .from('entry_carts')
      .delete()
      .eq('exhibitor_id', profileId)
      .eq('show_id', SHOW_ID)
      .eq('status', 'active')
  );
}

/**
 * Removes what the journey's checkout created, so later specs in the same serial pass read the
 * show as seeded. The paid cart and its `cart_fulfillment_lines` stay: fulfillment lines are
 * money history and their trigger refuses a delete; the isolated target is reseeded per run.
 * The ledger rows go first because `show_payments.entry_id` restricts the entry delete; an entry
 * some other row still references is retired with `deleted_at` instead.
 */
export async function removeClashJourney(admin: SupabaseClient): Promise<void> {
  await discardActiveCarts(admin);
  const ids = (await journeyEntries(admin)).map(entry => entry.id);
  if (ids.length === 0) return;
  await ok('delete journey payments', admin.from('show_payments').delete().in('entry_id', ids));
  const { error } = await admin.from('entries').delete().in('id', ids);
  if (error) {
    await ok(
      'retire journey entries',
      admin.from('entries').update({ deleted_at: new Date().toISOString() }).in('id', ids)
    );
  }
}
