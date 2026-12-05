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
 * Trial 4 (...024) Handler Discrimination Advanced, the seed's full-class fixture (MYK9-515).
 * It is the one class the load fixture never touches: `seed-load-fixture.sql` enters dozens of
 * exhibitor@myk9t.com's generated dogs in ...032-...039, so in any of those every one of them
 * clashes with Willow and Ranger and the prompt asks 127 questions (first Regression run,
 * 2026-12-05). Its only entry is Cooper, owned by secretary@myk9t.com, so no other dog of this
 * owner is in it. It is capped at that one entry, so setup raises the cap for the journey's two
 * and teardown puts it back; the wait-list journey reads the same class and restores it too.
 * The trial carries no confirmed judge assignment, so judge-day capacity cannot mark it full.
 */
export const TRIAL_ID = 'dededede-0000-0000-0000-000000000024';
export const CLASS_ID = 'dec1a55e-0000-0000-0000-000000000045';
export const CLASS_NAME = 'Handler Discrimination Advanced';
/** The seed's one entry in the class (MYK9-515). */
const COOPER_ID = 'dededede-0000-0000-0000-000000000046';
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

/** What setup changed, for teardown to put back. */
export interface ClashJourneySnapshot {
  maxEntries: number | null;
}

/**
 * Starts from a clean slate: the class holds only Cooper (so Willow and Ranger are not already
 * entered, and no other dog of their owner is there to raise a second question), it has room for
 * two more, and the exhibitor has no unsubmitted cart for the show (the wizard would restore it
 * and toggle selections).
 */
export async function prepareClashJourney(admin: SupabaseClient): Promise<ClashJourneySnapshot> {
  const entries = await must(
    'read class entries',
    admin.from('entries').select('dog_id').eq('class_id', CLASS_ID).is('deleted_at', null)
  );
  expect(
    entries.map(entry => entry.dog_id),
    `the seed enters only Cooper in ${CLASS_NAME}`
  ).toEqual([COOPER_ID]);
  const cls = await must(
    'read class cap',
    admin.from('classes').select('max_entries').eq('id', CLASS_ID).single()
  );
  await discardActiveCarts(admin);
  // Last, so a setup that fails earlier leaves the cap as the seed had it.
  await ok(
    'make room for two',
    admin.from('classes').update({ max_entries: 3 }).eq('id', CLASS_ID)
  );
  return { maxEntries: cls.max_entries as number | null };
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
export async function removeClashJourney(
  admin: SupabaseClient,
  snapshot: ClashJourneySnapshot
): Promise<void> {
  // The cap is shared with the wait-list journey, so it is put back even when entry cleanup
  // fails; that failure still fails the run.
  try {
    await discardActiveCarts(admin);
    const ids = (await journeyEntries(admin)).map(entry => entry.id);
    if (ids.length > 0) {
      await ok('delete journey payments', admin.from('show_payments').delete().in('entry_id', ids));
      const { error } = await admin.from('entries').delete().in('id', ids);
      if (error) {
        await ok(
          'retire journey entries',
          admin.from('entries').update({ deleted_at: new Date().toISOString() }).in('id', ids)
        );
      }
    }
  } finally {
    await ok(
      'restore class cap',
      admin.from('classes').update({ max_entries: snapshot.maxEntries }).eq('id', CLASS_ID)
    );
  }
}
