import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { must, ok } from '../secretary/waitlistJourneyFixture';

/**
 * Service-role setup and teardown for `copyClassesAcrossTrialsFixture.spec.ts` (MYK9-3171).
 *
 * Heartland (show ...010) runs four trials that share no element and level, so the seed cannot
 * produce a copy. This fixture adds disposable classes shaped like a show that does: the same
 * element, level and A/B divisions across all four trials, with the cases that make a copy
 * interesting (a division one trial lacks, a different price, a full class). The admin client
 * comes from `waitlistAdmin()`, which refuses any Supabase URL that is not on this machine.
 */

export const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
export const ELEMENT = 'Buried';
export const LEVEL = 'Advanced';

const TRIALS = {
  t1: 'dededede-0000-0000-0000-000000000021',
  t2: 'dededede-0000-0000-0000-000000000022',
  t3: 'dededede-0000-0000-0000-000000000023',
  t4: 'dededede-0000-0000-0000-000000000024',
} as const;
type TrialKey = keyof typeof TRIALS;

/** A seed class to clone, so every column the class step reads is already valid. */
const TEMPLATE_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000031';
/** The seed's one entry in the full-class fixture (Cooper, owned by another account). */
const FULL_CLASS_SEED_ID = 'dec1a55e-0000-0000-0000-000000000045';

export const DOGS = {
  Willow: 'dededede-0000-0000-0000-000000000041',
  Ranger: 'dededede-0000-0000-0000-000000000042',
} as const;

interface FixtureSpec {
  trial: TrialKey;
  section: 'A' | 'B';
  fee: number;
  full?: boolean;
}

/**
 * Trial 1 holds the A and B picks. Trial 2 offers both at the same price. Trial 3 offers only A,
 * at a different price. Trial 4 offers A full (one seat, taken, no wait list) and B open.
 */
const LAYOUT: FixtureSpec[] = [
  { trial: 't1', section: 'A', fee: 30 },
  { trial: 't1', section: 'B', fee: 30 },
  { trial: 't2', section: 'A', fee: 30 },
  { trial: 't2', section: 'B', fee: 30 },
  { trial: 't3', section: 'A', fee: 35 },
  { trial: 't4', section: 'A', fee: 30, full: true },
  { trial: 't4', section: 'B', fee: 30 },
];

export interface FixtureClass {
  id: string;
  trial: TrialKey;
  trialId: string;
  section: 'A' | 'B';
  fee: number;
}

export interface CopyFixture {
  classes: FixtureClass[];
  entryIds: string[];
  /** The fixture class for a trial and division. */
  find(trial: TrialKey, section: 'A' | 'B'): FixtureClass;
}

export async function createCopyFixture(admin: SupabaseClient): Promise<CopyFixture> {
  const template = await must(
    'read template class',
    admin.from('classes').select('*').eq('id', TEMPLATE_CLASS_ID).single()
  );
  const classes: FixtureClass[] = LAYOUT.map(spec => ({
    id: randomUUID(),
    trial: spec.trial,
    trialId: TRIALS[spec.trial],
    section: spec.section,
    fee: spec.fee,
  }));
  const fixture: CopyFixture = {
    classes,
    entryIds: [],
    find: (trial, section) => {
      const found = classes.find(c => c.trial === trial && c.section === section);
      if (!found) throw new Error(`No fixture class for ${trial} ${section}`);
      return found;
    },
  };
  try {
    await ok(
      'insert fixture classes',
      admin.from('classes').insert(
        classes.map((cls, index) => ({
          ...template,
          id: cls.id,
          trial_id: cls.trialId,
          name: `${ELEMENT} ${LEVEL} ${cls.section}`,
          element: ELEMENT,
          level: LEVEL,
          section: cls.section,
          entry_fee: cls.fee,
          status: 'upcoming',
          status_source: 'derived',
          is_scoring_finalized: false,
          actual_start_time: null,
          actual_end_time: null,
          scored_count: 0,
          max_entries: LAYOUT[index]?.full ? 1 : null,
          allow_waitlist: LAYOUT[index]?.full ? false : template.allow_waitlist,
          display_order: 50 + index,
          version: 1,
        }))
      )
    );
    const full = classes.find((_, index) => LAYOUT[index]?.full);
    if (full) fixture.entryIds.push(await fillClass(admin, full.id, full.trialId));
  } catch (error) {
    await removeCopyFixture(admin, fixture);
    throw error;
  }
  return fixture;
}

/** One entry in the class, cloned from Cooper's seed entry so every entry trigger is satisfied. */
async function fillClass(admin: SupabaseClient, classId: string, trialId: string): Promise<string> {
  const seed = await must(
    'read the seed full-class entry',
    admin
      .from('entries')
      .select('*')
      .eq('class_id', FULL_CLASS_SEED_ID)
      .is('deleted_at', null)
      .limit(1)
      .single()
  );
  const id = randomUUID();
  await ok(
    'fill the full class',
    admin.from('entries').insert({
      ...seed,
      id,
      class_id: classId,
      trial_id: trialId,
      run_order: 1,
      registration_id: null,
      final_placement: null,
      scoring_completed_at: null,
      deleted_at: null,
      version: 1,
    })
  );
  return id;
}

/** What is in the exhibitor's carts for these classes, as `dog_id:class_id` keys. */
export async function cartLines(admin: SupabaseClient, classIds: string[]) {
  const rows = await must(
    'read cart lines',
    admin
      .from('entry_cart_items')
      .select('id, dog_id, class_id, entry_fee_cents')
      .in('class_id', classIds)
  );
  return rows as Array<{
    id: string;
    dog_id: string;
    class_id: string;
    entry_fee_cents: number | null;
  }>;
}

export async function removeCopyFixture(admin: SupabaseClient, fixture: CopyFixture) {
  const classIds = fixture.classes.map(c => c.id);
  await ok('delete cart lines', admin.from('entry_cart_items').delete().in('class_id', classIds));
  if (fixture.entryIds.length > 0) {
    await ok('delete fixture entries', admin.from('entries').delete().in('id', fixture.entryIds));
  }
  await ok('delete fixture classes', admin.from('classes').delete().in('id', classIds));
}

/** Every cart line and live entry the two test dogs hold outside the fixture classes. */
export async function untouchedState(admin: SupabaseClient, fixture: CopyFixture) {
  const fixtureIds = new Set(fixture.classes.map(c => c.id));
  const dogIds = Object.values(DOGS);
  const lines = await must(
    'read the dogs cart lines',
    admin.from('entry_cart_items').select('id, dog_id, class_id').in('dog_id', dogIds)
  );
  const entries = await must(
    'read the dogs entries',
    admin.from('entries').select('id, dog_id, class_id').in('dog_id', dogIds).is('deleted_at', null)
  );
  const key = (row: { id: string }) => row.id;
  return {
    cartLines: lines
      .filter(row => !fixtureIds.has(row.class_id as string))
      .map(key)
      .sort(),
    entries: entries.map(key).sort(),
  };
}
