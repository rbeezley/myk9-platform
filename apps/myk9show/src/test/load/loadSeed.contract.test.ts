import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOAD_EXHIBITOR_COUNT, loadExhibitorOrdinalForDog } from './loadExhibitors';
import {
  LOAD_SHOWS,
  LOAD_TOTAL_GENERATED_ENTRY_COUNT,
  loadEntryFixtureFor,
  PRIMARY_LOAD_SHOW,
} from './loadFixture';

const repoRoot = resolve(process.cwd(), '../..');
// seed-demo.sql is the lean canonical reseed: it DELETES the load ranges.
// seed-load-fixture.sql is the opt-in fixture that CREATES them (MYK9-558).
const seed = readFileSync(resolve(repoRoot, 'supabase/seed-demo.sql'), 'utf8');
const fixture = readFileSync(resolve(repoRoot, 'supabase/seed-load-fixture.sql'), 'utf8');

describe('canonical MYK9-109 load fixture', () => {
  it('adds 63 deterministic dogs across the eight non-finalized canonical classes', () => {
    expect(fixture).toContain('-- MYK9-109 LOAD FIXTURE START');
    expect(fixture).toContain('generate_series(1, 63)');
    expect(fixture).toContain('generate_series(1, 8)');
    expect(fixture).toContain('63 dogs x 8 classes = 504');
    expect(fixture).toContain('excludes finalized class dec1a55e-0000-0000-0000-000000000031');
  });

  it('keeps the load fixture out of the lean canonical reseed', () => {
    // MYK9-558: a plain seed-demo.sql run must leave no load rows behind, so it
    // must not create any. It still deletes them (next test).
    expect(seed).not.toContain('-- MYK9-109 LOAD FIXTURE START');
    expect(seed).not.toContain('-- 17b. MULTI-SHOW LOAD FIXTURE');
    expect(seed).not.toMatch(
      /INSERT INTO public\.(dogs|entries|armbands|shows|trials|classes|clubs)[^;]*a1090000-/
    );
    expect(seed).toContain('seed-demo expected 13 demo-show entries (lean set)');
    const handAuthored = PRIMARY_LOAD_SHOW.showEntryCount - PRIMARY_LOAD_SHOW.generatedEntryCount;
    expect(seed).toContain(`IF v_entry_count <> ${handAuthored} THEN`);
    expect(seed).toContain('seed-demo expected no MYK9-109 load-fixture rows after a reseed');
  });

  it('refuses to apply the load fixture twice or without the lean set', () => {
    expect(fixture).toContain('run supabase/seed-demo.sql first');
    expect(fixture).toContain('the load fixture is already applied');
    // No cleanup of its own: seed-demo.sql owns every delete.
    expect(fixture).not.toMatch(/\bDELETE FROM\b/);
    expect(fixture).not.toMatch(/\bTRUNCATE\b/);
  });

  it('cleans the deterministic range before recreating it', () => {
    expect(seed).toContain('-- MYK9-109 LOAD FIXTURE CLEANUP');
    expect(seed).toMatch(/DELETE FROM public\.entries[\s\S]+myk9_109/);
    expect(seed).toMatch(/DELETE FROM public\.dogs[\s\S]+myk9_109/);
  });

  it('refuses to replace a show while packet snapshots still reference storage objects', () => {
    expect(seed).not.toContain('DELETE FROM public.trial_packet_snapshots');
    expect(seed).toMatch(
      /IF EXISTS[\s\S]*FROM public\.trial_packet_snapshots[\s\S]*RAISE EXCEPTION/
    );
  });

  it('asserts the declared show total the fixture computes', () => {
    expect(fixture).toContain(`IF v_entry_count <> ${PRIMARY_LOAD_SHOW.showEntryCount} THEN`);
    expect(fixture).toContain(
      `MYK9-109 expected ${PRIMARY_LOAD_SHOW.showEntryCount} demo-show entries`
    );
  });
});

/**
 * These assertions are numeric rather than textual wherever possible. A test that
 * greps for a string proves someone typed it, not that the seed produces what the
 * fixture claims — and the seed cannot be executed here (no container runtime), so
 * agreement between the two files is the only check available before CI.
 */
describe('multi-show seed agrees with the fixture', () => {
  const midShows = LOAD_SHOWS.slice(1);

  /**
   * Just the 17b insert block. Slicing to end-of-file would sweep in the 17c
   * full-class cap and the show-0 postcondition that follow it, which
   * legitimately name show 0.
   */
  const multiShowBlock = (() => {
    const start = fixture.indexOf('-- 17b. MULTI-SHOW LOAD FIXTURE');
    const end = fixture.indexOf('-- 17c.', start);
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return fixture.slice(start, end);
  })();

  it('declares the block and its provenance', () => {
    expect(fixture).toContain('-- 17b. MULTI-SHOW LOAD FIXTURE (shows 1-3)');
    expect(fixture).toContain('apps/myk9show/src/test/load/loadFixture.ts');
  });

  it('generates exactly the number of shows, trials, classes and dogs the fixture declares', () => {
    expect(fixture).toContain(`generate_series(1, ${midShows.length}) AS load_shows(s)`);
    expect(fixture).toContain(`generate_series(1, ${midShows[0].trials.length}) AS load_trials(t)`);
    expect(fixture).toContain(`generate_series(1, ${midShows[0].ringCount}) AS load_classes(c)`);
    expect(fixture).toContain(
      `generate_series(1, ${midShows[0].dogCount}) AS load_dogs(dog_number)`
    );
  });

  it('uses the fixture ring count in the entry-number formula', () => {
    // entry_number = (dog - 1) * ringCount + class. A mismatch here would give
    // every show the wrong entry ids without changing any literal id in the file.
    expect(fixture).toContain(`((dog_number - 1) * ${midShows[0].ringCount}) + class_number`);
  });

  it('derives armband numbers the same way the fixture does', () => {
    // Fixture: armbandBase = 2000 + index * 1000, armband = base + dogNumber.
    expect(midShows[0].armbandBase).toBe(3000);
    expect(fixture).toContain('2000 + (s * 1000) + dog_number');
  });

  it('emits every id inside a range the cleanup block deletes', () => {
    const ranges = [
      ['a1090000-0000-0000-0001-', 'a1090000-0000-0000-0002-'], // dogs
      ['a1090000-0000-0000-0002-', 'a1090000-0000-0000-0003-'], // entries
      ['a1090000-0000-0000-0003-', 'a1090000-0000-0000-0004-'], // armbands
      ['a1090000-0000-0000-0010-', 'a1090000-0000-0000-0011-'], // shows
      ['a1090000-0000-0000-0011-', 'a1090000-0000-0000-0012-'], // trials
      ['a1090000-0000-0000-0012-', 'a1090000-0000-0000-0013-'], // classes
      ['a1090000-0000-0000-0013-', 'a1090000-0000-0000-0014-'], // clubs
    ];
    for (const [lower, upper] of ranges) {
      // Each range must be both written by the load fixture and removed by the
      // lean reseed's cleanup, or rows accumulate one orphaned set per reseed.
      expect(fixture).toContain(`${lower}%s%s`);
      expect(seed).toContain(`${lower}000000000000'::uuid`);
      expect(seed).toContain(`${upper}000000000000'::uuid`);
    }
  });

  it('places every mid-show fixture id in one of those ranges', () => {
    for (const show of midShows) {
      expect(show.showId.startsWith('a1090000-0000-0000-0010-')).toBe(true);
      for (const trial of show.trials) {
        expect(trial.trialId.startsWith('a1090000-0000-0000-0011-')).toBe(true);
        for (const classId of trial.classIds) {
          expect(classId.startsWith('a1090000-0000-0000-0012-')).toBe(true);
        }
      }
      const entry = loadEntryFixtureFor(show.index, 1);
      expect(entry.entryId.startsWith('a1090000-0000-0000-0002-')).toBe(true);
      expect(entry.dogId.startsWith('a1090000-0000-0000-0001-')).toBe(true);
    }
  });

  it('gives each additional show its own club', () => {
    // `manageable_show_ids()` resolves through a CLUB-scoped arm
    // (`is_trial_secretary(s.club_id)`), so shows sharing a club are all
    // manageable by that club's secretary regardless of show-scoped grants.
    // Per-show credential scoping is impossible on a shared club.
    expect(multiShowBlock).toContain('INSERT INTO public.clubs');
    expect(multiShowBlock).toContain(
      "format('a1090000-0000-0000-0013-%s%s', s, lpad('1', 11, '0'))::uuid,\n  30.00"
    );
  });

  it('deletes clubs after their shows, never before', () => {
    const showDelete = seed.indexOf(
      "DELETE FROM public.shows\nWHERE id >= 'a1090000-0000-0000-0010-000000000000'"
    );
    const clubDelete = seed.indexOf(
      "DELETE FROM public.clubs\nWHERE id >= 'a1090000-0000-0000-0013-000000000000'"
    );
    expect(showDelete).toBeGreaterThan(-1);
    expect(clubDelete).toBeGreaterThan(showDelete);
  });

  it('grants each per-show secretary conditionally, never breaking a reseed', () => {
    // These accounts come from the admin API, not this seed. An unconditional
    // grant would fail every reseed until someone provisions them; the harness
    // fails closed at dispatch instead.
    expect(fixture).toContain("format('load-secretary-%s@myk9t.com', s)");
    expect(fixture).toContain('p.auth_user_id IS NOT NULL');
    // Must NOT appear in the preflight that raises on a missing account.
    const preflight = seed.slice(0, seed.indexOf('-- 0. Idempotency'));
    expect(preflight).not.toContain('load-secretary-');
  });

  it('pairs every per-show secretary grant with club membership in the same club', () => {
    // HISTORY: a club-scoped secretary grant was INERT without a club_members row,
    // because is_trial_secretary() required is_active_club_member(user_id, club_id),
    // so the account resolved to zero manageable shows rather than to its own show.
    // Verified against staging 2026-08-28 -- all three held the role, none held a
    // membership, and the harness would only have reported "manages nothing"
    // from the shard job, after the reseed had spent the approved window.
    //
    // That coupling is gone: appointment alone now grants show access, so the seed
    // no longer NEEDS the membership row. It is kept because the load fixtures should
    // look like real clubs, and asserted because a silent drop would make the seed
    // diverge from what it claims to model.
    const block = multiShowBlock;
    expect(block).toContain('INSERT INTO public.club_members');
    expect(block).toContain('ON CONFLICT (club_id, person_id) DO NOTHING');

    // The membership must land in the SAME club the grant is scoped to. Both
    // derive the club id from the same format() expression, so a divergence
    // here is what a wrong-club membership would look like.
    const clubExpr = "format('a1090000-0000-0000-0013-%s%s', s, lpad('1', 11, '0'))::uuid";
    const membershipStart = block.indexOf('INSERT INTO public.club_members');
    const membership = block.slice(membershipStart, block.indexOf(';', membershipStart));
    expect(membership).toContain(clubExpr);
    expect(membership).toContain("format('load-secretary-%s@myk9t.com', s)");
    expect(membership).toContain("'active'");

    // Conditional like the grant: a missing account drops out of the JOIN rather
    // than breaking every reseed.
    expect(membership).toContain('JOIN public.people p');
    expect(membership).not.toContain('generate_series(1, 4)');
  });

  it('deletes armbands before dogs, so the dog delete cannot be blocked', () => {
    const armbandRange = seed.indexOf("id >= 'a1090000-0000-0000-0003-000000000000'");
    const dogRange = seed.indexOf("id >= 'a1090000-0000-0000-0001-000000000000'");
    expect(armbandRange).toBeGreaterThan(-1);
    expect(dogRange).toBeGreaterThan(-1);
    expect(armbandRange).toBeLessThan(dogRange);
  });

  it('asserts the platform-wide totals the fixture computes', () => {
    expect(fixture).toContain(`found %', v_total`);
    expect(fixture).toContain(`<> ${LOAD_TOTAL_GENERATED_ENTRY_COUNT} THEN`);
    expect(fixture).toContain(`<> ${midShows[0].generatedEntryCount} THEN`);
    expect(fixture).toContain(`<> ${midShows.length} THEN`);
  });

  it('enables self-check-in explicitly rather than relying on the cascade default', () => {
    // The exhibitor self-check-in workload writes check_in_status, one of the
    // class-row lock holders under test. An absent settings row would default to
    // enabled today, but silently follow any future change to that default.
    expect(multiShowBlock).toContain('INSERT INTO public.show_visibility_settings');
    expect(multiShowBlock).toContain(
      "'open', 'class_complete', 'immediate', 'immediate', 'immediate', true"
    );
  });

  it('runs the load shows on show day in the trials own zone, not weeks ahead', () => {
    // MYK9-3026: exhibitor ringside pages sit behind the show-day access gate,
    // which opens only when the show-local date falls inside the show's dates.
    // Load runs start at night, when the UTC date is already tomorrow in Chicago,
    // so the anchor must be the Chicago date, never CURRENT_DATE.
    expect(multiShowBlock).toContain("(now() AT TIME ZONE 'America/Chicago')::date");
    expect(multiShowBlock).not.toMatch(/CURRENT_DATE\s*\+\s*4[5-7]/);
    expect(multiShowBlock).toContain("'AKC', 'America/Chicago', 1");
    // Registration stays open through show day: the checkout fixtures need it.
    expect(multiShowBlock).not.toMatch(
      /\)\s*-\s*1\)::timestamp AT TIME ZONE 'UTC'\),\s*\n\s*format\('%s00 Fairgrounds/
    );
  });

  it('moves the demo show to show day for the rehearsal, ids and entries untouched', () => {
    // MYK9-3026: show 0 is the canonical demo show, dated 45 days out, so exhibitor sessions on its
    // rings hit the ringside show-day gate. The fixture re-dates it (seed-demo.sql DELETEs and
    // re-inserts it, so the restore step puts the canonical dates back).
    const dayFile = readFileSync(resolve(repoRoot, 'supabase/seed-load-demo-show-day.sql'), 'utf8');
    // Not in the shared fixture: the isolated e2e stack seeds that too (MYK9-3026).
    expect(fixture).not.toContain('DEMO SHOW ON SHOW DAY');
    expect(fixture).not.toContain(PRIMARY_LOAD_SHOW.trials[0].trialId + "'::uuid THEN 0");
    const block = dayFile.slice(dayFile.indexOf('BEGIN;'), dayFile.lastIndexOf('COMMIT;'));
    expect(block).toContain('UPDATE public.shows');
    expect(block).toContain('UPDATE public.trials');
    expect(block).toContain("WHERE id = '" + PRIMARY_LOAD_SHOW.showId + "'::uuid");
    expect(block).toContain("(now() AT TIME ZONE 'America/Chicago')::date");
    expect(block).not.toMatch(/CURRENT_DATE/);
    expect(block).not.toMatch(/INSERT INTO|DELETE FROM/);
    for (const trial of PRIMARY_LOAD_SHOW.trials) expect(block).toContain(trial.trialId);
    expect(block).toContain("expected the demo show''s 4 trials on show day");
    // The re-date must not queue "show changed" emails to the show's entrants (MYK9-3026).
    expect(block).toContain('DISABLE TRIGGER trg_queue_show_changed_email_trial');
    expect(block).toContain('ENABLE TRIGGER trg_queue_show_changed_email_trial');
    expect(block.indexOf('DISABLE TRIGGER')).toBeLessThan(block.indexOf('UPDATE public.trials'));
    expect(block.indexOf('ENABLE TRIGGER')).toBeGreaterThan(block.indexOf('UPDATE public.trials'));
    expect(block).toContain('show-changed email job');
  });

  it('leaves nothing on the four load shows for the scheduled email runs', () => {
    // MYK9-3377: the load accounts have no mailbox and Resend allows 100 emails a day.
    const dayFile = readFileSync(resolve(repoRoot, 'supabase/seed-load-demo-show-day.sql'), 'utf8');
    const code = dayFile.replace(/--.*$/gm, '');
    const statements = code.slice(0, code.indexOf('DO $$')).split(';');
    const stamp = statements.find(sql => sql.includes('UPDATE public.entries')) ?? '';
    const packet = statements.find(sql => sql.includes('uses_paper_packet = false')) ?? '';
    for (const column of ['confirmation_email', 'reminder_email']) {
      expect(stamp).toMatch(new RegExp(`${column}_sent_at\\s*= now\\(\\)`));
      expect(stamp).toMatch(new RegExp(`${column}_status\\s*= 'sent'`));
    }
    for (const sql of [stamp, packet]) {
      expect(sql).toContain(`'${PRIMARY_LOAD_SHOW.showId}'::uuid`);
      expect(sql).toContain("'a1090000-0000-0000-0010-000000000000'::uuid");
      expect(sql).toContain("'a1090000-0000-0000-0011-000000000000'::uuid");
    }
    // The rehearsal itself refuses to run if a load entry could still be emailed.
    expect(code).toContain("RAISE EXCEPTION 'MYK9-3377");
    // The id range above is the one the other three shows are seeded in.
    for (const show of LOAD_SHOWS.slice(1)) {
      expect(show.showId.startsWith('a1090000-0000-0000-0010-')).toBe(true);
    }
    // The isolated e2e stack seeds the shared fixture and must keep sending.
    expect(fixture).not.toContain('uses_paper_packet = false');
    expect(fixture).not.toContain('confirmation_email_sent_at');
  });

  it('sends nothing from a reseed or from the entry-rush show', () => {
    // MYK9-3377: the rehearsal restores with seed-demo.sql, and the rush accepts hundreds of entries.
    const code = (file: string) =>
      readFileSync(resolve(repoRoot, file), 'utf8').replace(/--.*$/gm, '');
    const stamp =
      code('supabase/seed-demo.sql')
        .split(';')
        .find(sql => sql.includes('UPDATE public.entries') && sql.includes('email_sent_at')) ?? '';
    for (const column of ['confirmation_email', 'reminder_email']) {
      expect(stamp).toMatch(new RegExp(`${column}_sent_at\\s*= now\\(\\)`));
      expect(stamp).toMatch(new RegExp(`${column}_status\\s*= 'sent'`));
    }
    expect(stamp).toContain("entry_status = 'confirmed'");
    // Only this reseed's rows: preserved entries keep their own email state.
    expect(stamp).toMatch(/AND created_at = now\(\)/);
    const entryColumns = code('supabase/seed-demo.sql').match(
      /INSERT INTO public\.entries \([^)]*\)/g
    );
    expect(entryColumns?.length).toBeGreaterThan(0);
    for (const columns of entryColumns ?? []) expect(columns).not.toContain('created_at');
    expect(code('supabase/seed-entry-rush-fixture.sql')).toMatch(
      /INSERT INTO public\.show_lifecycle_email_steps[^;]*'accepted', false\)[^;]*DO UPDATE SET is_enabled = false/
    );
  });

  it('leaves the original show untouched by the multi-show block', () => {
    expect(multiShowBlock).not.toContain(PRIMARY_LOAD_SHOW.showId);
    for (const classId of PRIMARY_LOAD_SHOW.classIds) {
      expect(multiShowBlock).not.toContain(classId);
    }
  });
});

/**
 * MYK9-3335: the seed's owner table is SQL arithmetic over the same account layout
 * `loadExhibitors.ts` declares. Evaluate the SQL formulas here and compare them dog by dog.
 */
describe('per-exhibitor ownership agrees with loadExhibitors.ts', () => {
  const sqlOrdinal = (showIndex: number, dogNumber: number): number =>
    showIndex === 0
      ? 1 + Math.floor((dogNumber - 1) / 2)
      : 33 + (showIndex - 1) * 21 + Math.floor((dogNumber - 1) / 3);

  it('declares the two ordinal formulas it is compared against', () => {
    expect(fixture).toContain('1 + ((d - 1) / 2) AS ordinal');
    expect(fixture).toContain('33 + ((s - 1) * 21) + ((d - 1) / 3)');
  });

  it('hands every dog the account the harness expects', () => {
    for (const show of LOAD_SHOWS) {
      for (let dogNumber = 1; dogNumber <= show.dogCount; dogNumber += 1) {
        expect(sqlOrdinal(show.index, dogNumber)).toBe(
          loadExhibitorOrdinalForDog(show.index, dogNumber)
        );
      }
    }
  });

  it('creates one isolated-stack owner for every account the fixture looks up (MYK9-3922)', () => {
    const owners = readFileSync(
      resolve(repoRoot, 'supabase/seed-isolated-e2e-load-owners.sql'),
      'utf8'
    );
    expect(owners).toContain(`generate_series(1, ${LOAD_EXHIBITOR_COUNT})`);
    expect(owners).toContain("format('load-exhibitor-%s@myk9t.com'");
  });

  it('no longer assigns any load row to the shared demo exhibitor directly', () => {
    const inserts = fixture.slice(fixture.indexOf('-- 17. MYK9-109 LOAD FIXTURE START'));
    expect(inserts).not.toContain("= 'exhibitor@myk9t.com'");
    const uses = inserts.match(/FROM load_exhibitor_owner o/g) ?? [];
    expect(uses).toHaveLength(4);
  });
});
