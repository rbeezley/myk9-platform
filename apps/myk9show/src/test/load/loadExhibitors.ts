import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { assertFixtureSignInAllowed } from '../productionFixtureGuard';
import type { LoadSessionAssignment } from './loadAssignments';
import { LOAD_SHOWS, loadEntryFixtureFor } from './loadFixture';

/**
 * One load exhibitor account per small group of dogs (MYK9-3335).
 *
 * The first fixture gave every one of the 252 load dogs and 1,260 load entries to
 * `exhibitor@myk9t.com`, so every exhibitor browser and virtual reader read, polled and
 * checked in as one account with 1,260 entries. A real exhibitor owns one to three dogs
 * and two to eight entries, and the per-account reads (`get_account_today_entries`,
 * `get_my_entry_queue_places`, the entry-results view, the notification monitor) scale
 * with what the account owns. Measured on live data the same day: see the PR.
 *
 * Mirrors `supabase/seed-load-fixture.sql` (the `load_exhibitor_owner` table); SQL cannot
 * import these constants, so `loadSeed.contract.test.ts` pins the two together.
 */

/** Dogs per account on the large show, which gives each dog 8 entries (16 entries). */
export const LARGE_SHOW_DOGS_PER_EXHIBITOR = 2;
/** Dogs per account on the mid shows, 4 entries each (12 entries). */
export const MID_SHOW_DOGS_PER_EXHIBITOR = 3;
/** The most dogs any load account may own. */
export const LOAD_EXHIBITOR_MAX_DOGS = 3;
/** Every load exhibitor shares this password; the accounts hold nothing but fixture rows. */
export const LOAD_EXHIBITOR_PASSWORD_ENV = 'E2E_LOAD_EXHIBITOR_PASSWORD';

const dogsPerExhibitor = (showIndex: number): number =>
  showIndex === 0 ? LARGE_SHOW_DOGS_PER_EXHIBITOR : MID_SHOW_DOGS_PER_EXHIBITOR;

const accountsInShow = (showIndex: number): number => {
  const show = LOAD_SHOWS[showIndex];
  if (!show) throw new Error(`Unknown load show ${showIndex}.`);
  return Math.ceil(show.dogCount / dogsPerExhibitor(showIndex));
};

/** Accounts before this show's first one (ordinals are 1-based, shows in order). */
const accountsBeforeShow = (showIndex: number): number =>
  LOAD_SHOWS.slice(0, showIndex).reduce((total, show) => total + accountsInShow(show.index), 0);

export const LOAD_EXHIBITOR_COUNT = LOAD_SHOWS.reduce(
  (total, show) => total + accountsInShow(show.index),
  0
);

/** Global 1-based account ordinal that owns a dog. */
export function loadExhibitorOrdinalForDog(showIndex: number, dogNumber: number): number {
  const show = LOAD_SHOWS[showIndex];
  if (!show || !Number.isInteger(dogNumber) || dogNumber < 1 || dogNumber > show.dogCount) {
    throw new Error(`No load dog ${dogNumber} in show ${showIndex}.`);
  }
  return accountsBeforeShow(showIndex) + Math.ceil(dogNumber / dogsPerExhibitor(showIndex));
}

/** The show an account's dogs are in and how many entries it owns there. */
export function loadExhibitorProfile(ordinal: number): {
  showIndex: number;
  showId: string;
  ownEntryCount: number;
} {
  for (const show of LOAD_SHOWS) {
    const first = accountsBeforeShow(show.index) + 1;
    const last = first + accountsInShow(show.index) - 1;
    if (ordinal < first || ordinal > last) continue;
    const dogs = Math.min(
      dogsPerExhibitor(show.index),
      show.dogCount - (ordinal - first) * dogsPerExhibitor(show.index)
    );
    return { showIndex: show.index, showId: show.showId, ownEntryCount: dogs * show.ringCount };
  }
  throw new Error(`Load exhibitor ordinal ${ordinal} is out of range.`);
}

export function loadExhibitorEmail(ordinal: number): string {
  if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > LOAD_EXHIBITOR_COUNT) {
    throw new Error(`Load exhibitor ordinal must be 1..${LOAD_EXHIBITOR_COUNT}; got ${ordinal}.`);
  }
  return `load-exhibitor-${String(ordinal).padStart(2, '0')}@myk9t.com`;
}

export const LOAD_EXHIBITOR_EMAILS: readonly string[] = Array.from(
  { length: LOAD_EXHIBITOR_COUNT },
  (_unused, index) => loadExhibitorEmail(index + 1)
);

/**
 * The account each exhibitor session acts as. A check-in must be the dog's owner, so it
 * takes its target dog's account; readers have no dog of their own and take their show's
 * accounts in turn, so a show's readers spread over all of its accounts.
 */
export function assignExhibitorAccounts(
  assignments: readonly LoadSessionAssignment[]
): ReadonlyMap<number, number> {
  const bySequence = new Map<number, number>();
  const nextReaderSlot = new Map<number, number>();
  for (const assignment of assignments) {
    if (assignment.role !== 'exhibitor') continue;
    const { showIndex, entryNumber } = assignment.target;
    if (assignment.kind === 'exhibitor-check-in') {
      const { dogNumber } = loadEntryFixtureFor(showIndex, entryNumber);
      bySequence.set(assignment.sequence, loadExhibitorOrdinalForDog(showIndex, dogNumber));
      continue;
    }
    const slot = nextReaderSlot.get(showIndex) ?? 0;
    nextReaderSlot.set(showIndex, slot + 1);
    bySequence.set(
      assignment.sequence,
      accountsBeforeShow(showIndex) + 1 + (slot % accountsInShow(showIndex))
    );
  }
  return bySequence;
}

export function resolveLoadExhibitorPassword(env: NodeJS.ProcessEnv): string {
  const password = env[LOAD_EXHIBITOR_PASSWORD_ENV];
  if (!password) {
    throw new Error(
      `${LOAD_EXHIBITOR_PASSWORD_ENV} is required: the load fixture gives each exhibitor its own ` +
        `account (${LOAD_EXHIBITOR_COUNT} of them). Provision them with ` +
        'apps/myk9show/scripts/setup-e2e-test-users.ts, then reseed the load fixture.'
    );
  }
  return password;
}

/** Signs one load exhibitor in over the API and returns its access token. */
export async function signInLoadExhibitor(
  supabaseUrl: string,
  anonKey: string,
  ordinal: number,
  password: string
): Promise<string> {
  assertFixtureSignInAllowed(supabaseUrl, 'load harness sign-in');
  const email = loadExhibitorEmail(ordinal);
  const client = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    // The status stays in the message: the setup retry treats a 5xx as transient by reading it.
    const status =
      error && 'status' in error && typeof error.status === 'number' ? error.status : undefined;
    throw new Error(
      `Could not sign in ${email}: ${error?.message ?? 'no session'}${status ? ` (HTTP ${status})` : ''}`
    );
  }
  return data.session.access_token;
}

export interface LoadDogOwner {
  readonly id: string;
  readonly owner_id: string | null;
}

const LOAD_DOG_ID_PATTERN = /^a1090000-0000-0000-0001-(\d)(\d{11})$/;

/**
 * What is wrong with who owns the load dogs, in words a run log can show. Empty means every
 * dog belongs to its own account and no account owns more than the cap.
 */
export function describeLoadExhibitorOwnership(
  dogs: readonly LoadDogOwner[],
  personIdByEmail: ReadonlyMap<string, string>
): string[] {
  const problems: string[] = [];
  const missing = LOAD_EXHIBITOR_EMAILS.filter(email => !personIdByEmail.has(email));
  if (missing.length > 0) {
    problems.push(
      `${missing.length} of ${LOAD_EXHIBITOR_COUNT} load exhibitor accounts are not provisioned ` +
        `(first: ${missing[0]})`
    );
  }
  const expectedDogs = LOAD_SHOWS.reduce((total, show) => total + show.dogCount, 0);
  if (dogs.length !== expectedDogs) {
    problems.push(
      `found ${dogs.length} load dogs, expected ${expectedDogs}; reseed the load fixture`
    );
  }
  const dogsPerOwner = new Map<string, number>();
  let misowned = 0;
  for (const dog of dogs) {
    const match = LOAD_DOG_ID_PATTERN.exec(dog.id);
    if (!match) continue;
    const ordinal = loadExhibitorOrdinalForDog(Number(match[1]), Number(match[2]));
    if (dog.owner_id) dogsPerOwner.set(dog.owner_id, (dogsPerOwner.get(dog.owner_id) ?? 0) + 1);
    if (dog.owner_id !== personIdByEmail.get(loadExhibitorEmail(ordinal))) misowned += 1;
  }
  if (misowned > 0) {
    problems.push(
      `${misowned} load dogs are not owned by their own load exhibitor; reseed the load fixture ` +
        'after provisioning the accounts'
    );
  }
  const heaviest = Math.max(0, ...dogsPerOwner.values());
  if (heaviest > LOAD_EXHIBITOR_MAX_DOGS) {
    problems.push(`one account owns ${heaviest} load dogs (limit ${LOAD_EXHIBITOR_MAX_DOGS})`);
  }
  return problems;
}

/**
 * Refuses a run on the old one-account fixture before the window is spent: the whole point of
 * a per-exhibitor fixture is lost if the seed quietly fell back to `exhibitor@myk9t.com`.
 */
export async function assertLoadExhibitorsProvisionedWith(client: SupabaseClient): Promise<void> {
  const people = await client
    .from('people')
    .select('id, email')
    .in('email', [...LOAD_EXHIBITOR_EMAILS]);
  if (people.error) throw new Error(`Could not read load exhibitors: ${people.error.message}`);
  const dogs = await client
    .from('dogs')
    .select('id, owner_id')
    .gte('id', 'a1090000-0000-0000-0001-000000000000')
    .lt('id', 'a1090000-0000-0000-0002-000000000000');
  if (dogs.error) throw new Error(`Could not read load dogs: ${dogs.error.message}`);
  const personIdByEmail = new Map<string, string>(
    (people.data ?? []).map(row => [String(row.email).toLowerCase(), String(row.id)])
  );
  const problems = describeLoadExhibitorOwnership(
    (dogs.data ?? []) as LoadDogOwner[],
    personIdByEmail
  );
  if (problems.length > 0) {
    throw new Error(`Load exhibitor fixture is not per-account: ${problems.join('; ')}.`);
  }
}

export async function assertLoadExhibitorsProvisioned(): Promise<void> {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing Supabase fixture-preflight credentials.');
  await assertLoadExhibitorsProvisionedWith(
    createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    })
  );
}
