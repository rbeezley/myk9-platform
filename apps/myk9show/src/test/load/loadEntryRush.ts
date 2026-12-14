/**
 * Entry-opening rush fixture (MYK9-3024, docs/plan-entry-rush-load-test.md).
 *
 * A dedicated, clearly named club and show whose entries are open, plus a pool of
 * test exhibitors that each own a few dogs. Everything here is deterministic so a
 * rehearsal, its cleanup and its count check agree on exactly which rows belong
 * to the rush, and nothing else is ever touched.
 *
 * Stripe test mode only: the fixture's club carries a sandbox account row and this
 * module never sees a Stripe key.
 *
 * Ids live in `a1090000-0000-0000-003x-…`, disjoint from every range
 * `seed-load-fixture.sql` and `seed-demo.sql` own, so a canonical reseed neither
 * removes nor collides with them. Removal is this module's job, not the reseed's.
 */

/** User steps the issue asks for, per compute size. */
export const RUSH_STEPS = [50, 100, 200, 300, 400] as const;
export type RushStep = (typeof RUSH_STEPS)[number];

/** The pool is sized for the largest step. */
export const RUSH_MAX_EXHIBITORS = 400;

export const RUSH_CLUB_ID = 'a1090000-0000-0000-0030-000000000001';
export const RUSH_SHOW_ID = 'a1090000-0000-0000-0031-000000000001';
export const RUSH_TRIAL_ID = 'a1090000-0000-0000-0032-000000000001';
export const RUSH_CLUB_NAME = 'Entry Rush Load Test Club';
export const RUSH_SHOW_NAME = 'Entry Rush Load Test Show (not a real show)';

/** Test accounts are keyed by this address pattern; cleanup matches it exactly. */
export const RUSH_EMAIL_DOMAIN = 'myk9t.com';
export const RUSH_EMAIL_PREFIX = 'rush-exhibitor-';
/**
 * The exact generated address set, 001 to 400. SQL cleanup and counts use this same
 * pattern, so another test account that merely shares the prefix is never touched
 * or counted.
 */
export const RUSH_EMAIL_REGEX =
  '^rush-exhibitor-(00[1-9]|0[1-9][0-9]|[1-3][0-9][0-9]|400)@myk9t\\.com$';
const RUSH_EMAIL_PATTERN = new RegExp(RUSH_EMAIL_REGEX);

/** True only for an address the rush fixture created. */
export function isRushEmail(email: string | undefined | null): boolean {
  return typeof email === 'string' && RUSH_EMAIL_PATTERN.test(email.toLowerCase());
}

/**
 * Four classes in one trial, one per element (a trial rejects a repeated class). The first two are limited so the full-class and
 * waitlist paths run at every step; the rest are open. 400 exhibitors enter the
 * limited classes far past 40, so overflow is certain from the 100 step upward and
 * likely at 50.
 */
export const RUSH_CLASSES = [
  { number: 1, element: 'Container', maxEntries: 40 },
  { number: 2, element: 'Interior', maxEntries: 40 },
  { number: 3, element: 'Exterior', maxEntries: null },
  { number: 4, element: 'Buried', maxEntries: null },
] as const;

export const RUSH_ENTRY_FEE = 30;

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

function assertExhibitorNumber(number: number): void {
  if (!Number.isInteger(number) || number < 1 || number > RUSH_MAX_EXHIBITORS) {
    throw new RangeError(
      `Rush exhibitor number must be an integer from 1 to ${RUSH_MAX_EXHIBITORS}; received ${number}.`
    );
  }
}

export function rushClassId(classNumber: number): string {
  return `a1090000-0000-0000-0033-${pad(classNumber, 12)}`;
}

export function rushEmail(number: number): string {
  assertExhibitorNumber(number);
  return `${RUSH_EMAIL_PREFIX}${pad(number, 3)}@${RUSH_EMAIL_DOMAIN}`;
}

/**
 * About 70% enter one or two dogs and 30% enter three, matching the issue's mix.
 * Position in each block of ten decides it, so any step size keeps the ratio.
 */
export function rushDogCount(number: number): 1 | 2 | 3 {
  assertExhibitorNumber(number);
  const slot = (number - 1) % 10;
  if (slot < 3) return 1;
  if (slot < 7) return 2;
  return 3;
}

/** About 10% go back or retry mid-flow (one slot in ten, offset from the large entrants). */
export function rushRetries(number: number): boolean {
  assertExhibitorNumber(number);
  return (number - 1) % 10 === 4;
}

export function rushDogId(exhibitorNumber: number, dogIndex: number): string {
  assertExhibitorNumber(exhibitorNumber);
  if (!Number.isInteger(dogIndex) || dogIndex < 1 || dogIndex > 3) {
    throw new RangeError(`Rush dog index must be 1 to 3; received ${dogIndex}.`);
  }
  return `a1090000-0000-0000-0034-${pad(exhibitorNumber * 10 + dogIndex, 12)}`;
}

export interface RushDogPlan {
  readonly id: string;
  readonly name: string;
  readonly callName: string;
  readonly registrationNumber: string;
}

export interface RushExhibitorPlan {
  readonly number: number;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly retries: boolean;
  readonly dogs: readonly RushDogPlan[];
}

export function planRushExhibitor(number: number): RushExhibitorPlan {
  const dogCount = rushDogCount(number);
  const dogs: RushDogPlan[] = [];
  for (let index = 1; index <= dogCount; index += 1) {
    dogs.push({
      id: rushDogId(number, index),
      name: `Rush Dog ${pad(number, 3)}-${index}`,
      callName: `Rush${pad(number, 3)}-${index}`,
      registrationNumber: `SRRUSH${pad(number, 3)}${index}`,
    });
  }
  return {
    number,
    email: rushEmail(number),
    firstName: 'Rush',
    lastName: `Exhibitor ${pad(number, 3)}`,
    retries: rushRetries(number),
    dogs,
  };
}

export function planRushFixture(exhibitorCount: number): readonly RushExhibitorPlan[] {
  if (
    !Number.isInteger(exhibitorCount) ||
    exhibitorCount < 1 ||
    exhibitorCount > RUSH_MAX_EXHIBITORS
  ) {
    throw new RangeError(
      `Rush fixture size must be an integer from 1 to ${RUSH_MAX_EXHIBITORS}; received ${exhibitorCount}.`
    );
  }
  return Array.from({ length: exhibitorCount }, (_, index) => planRushExhibitor(index + 1));
}

/** Dogs a fixture of this size creates; the cleanup count check expects 0 afterwards. */
export function rushDogTotal(exhibitorCount: number): number {
  return planRushFixture(exhibitorCount).reduce((total, plan) => total + plan.dogs.length, 0);
}

export const RUSH_DOG_RANGE = `d.id >= 'a1090000-0000-0000-0034-000000000000'::uuid
        AND d.id <  'a1090000-0000-0000-0035-000000000000'::uuid`;

const RUSH_EMAIL_MATCH = `lower(p.email) ~ '${RUSH_EMAIL_REGEX}'`;
const RUSH_PEOPLE_IDS = `(SELECT p.id FROM public.people p WHERE ${RUSH_EMAIL_MATCH})`;

/**
 * Payment history the rush show can own. Cart fulfilments and their lines are
 * immutable by trigger (migrations 20261004214700, 20261203194700), refund requests
 * keep their rows when a show goes (ON DELETE SET NULL), and refunds are never
 * automatic. Cleanup therefore never deletes any of it: it counts first and refuses
 * to run when any exists. Tearing down a rehearsal that completed a paid checkout is
 * designed and verified with PR 2, which is the first PR that can produce one.
 */
export const RUSH_PAYMENT_HISTORY_LABELS = [
  'show_payments',
  'cart_fulfillments',
  'stripe_orders',
  'refund_requests',
] as const;
export type RushPaymentHistoryLabel = (typeof RUSH_PAYMENT_HISTORY_LABELS)[number];

export const RUSH_PAYMENT_HISTORY_SQL = `SELECT
  (SELECT count(*) FROM public.show_payments WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.cart_fulfillments WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.stripe_orders WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.refund_requests WHERE show_id = '${RUSH_SHOW_ID}'::uuid);`;

/** Parses `psql -At -F '|'` output of RUSH_PAYMENT_HISTORY_SQL into the labels that are non-zero. */
export function rushPaymentHistory(output: string): readonly string[] {
  const fields = output.trim().split('|');
  if (fields.length !== RUSH_PAYMENT_HISTORY_LABELS.length) {
    throw new Error(
      `Rush payment-history query returned ${fields.length} fields; expected ${RUSH_PAYMENT_HISTORY_LABELS.length}.`
    );
  }
  return RUSH_PAYMENT_HISTORY_LABELS.flatMap((label, index) => {
    const value = Number(fields[index]);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(
        `Rush payment-history query returned an unreadable ${label} count: "${fields[index]}".`
      );
    }
    return value > 0 ? [`${label}: ${value}`] : [];
  });
}

/**
 * Cleanup, children first. Every statement is scoped to the rush show, the rush dog
 * range or the exact generated email set. No payment-history table is touched. Auth
 * users are removed afterwards through the admin API (scripts/entry-rush-fixture.ts).
 */
export const RUSH_CLEANUP_STATEMENTS: readonly string[] = [
  `DELETE FROM public.entries WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.shows WHERE id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.clubs WHERE id = '${RUSH_CLUB_ID}'::uuid;`,
  `DELETE FROM public.dog_registrations WHERE dog_id IN (SELECT d.id FROM public.dogs d WHERE ${RUSH_DOG_RANGE});`,
  `DELETE FROM public.dogs d WHERE ${RUSH_DOG_RANGE};`,
  `DELETE FROM public.exhibitor_profiles WHERE person_id IN ${RUSH_PEOPLE_IDS};`,
  `DELETE FROM public.people p WHERE ${RUSH_EMAIL_MATCH};`,
];

export const RUSH_COUNT_LABELS = [
  'entries',
  'show_payments',
  'cart_fulfillments',
  'stripe_orders',
  'refund_requests',
  'entry_carts',
  'waitlist_entries',
  'shows',
  'clubs',
  'dogs',
  'people',
  'auth_users',
] as const;
export type RushCountLabel = (typeof RUSH_COUNT_LABELS)[number];

/** One row, one column per label, in RUSH_COUNT_LABELS order. */
export const RUSH_COUNT_SQL = `SELECT
  (SELECT count(*) FROM public.entries WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.show_payments WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.cart_fulfillments WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.stripe_orders WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.refund_requests WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.entry_carts WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
     JOIN public.trials t ON t.id = c.trial_id WHERE t.show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.shows WHERE id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.clubs WHERE id = '${RUSH_CLUB_ID}'::uuid),
  (SELECT count(*) FROM public.dogs d WHERE ${RUSH_DOG_RANGE}),
  (SELECT count(*) FROM public.people p WHERE ${RUSH_EMAIL_MATCH}),
  (SELECT count(*) FROM auth.users p WHERE ${RUSH_EMAIL_MATCH});`;

export type RushCounts = Record<RushCountLabel, number>;

/** Parses `psql -At -F '|'` output of RUSH_COUNT_SQL. Throws on anything unreadable. */
export function parseRushCounts(output: string): RushCounts {
  const fields = output.trim().split('|');
  if (fields.length !== RUSH_COUNT_LABELS.length) {
    throw new Error(
      `Rush count query returned ${fields.length} fields; expected ${RUSH_COUNT_LABELS.length}.`
    );
  }
  const counts = {} as Record<RushCountLabel, number>;
  RUSH_COUNT_LABELS.forEach((label, index) => {
    const value = Number(fields[index]);
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(
        `Rush count query returned an unreadable ${label} count: "${fields[index]}".`
      );
    }
    counts[label] = value;
  });
  return counts;
}

/** The rows still standing; empty means cleanup is verified. */
export function rushLeftovers(counts: RushCounts): readonly string[] {
  return RUSH_COUNT_LABELS.filter(label => counts[label] !== 0).map(
    label => `${label}: ${counts[label]} left`
  );
}

export interface RushTargetConfig {
  readonly projectRef: string;
  readonly dbUrl: string;
  /** LOAD_TEST_SUPABASE_URL, allowed only for an isolated local stack. */
  readonly supabaseUrlOverride: string | undefined;
  /** LOAD_TEST_CLOUD_APPROVED === 'true' (hosted runs only). */
  readonly cloudApproved?: boolean;
  /** LOAD_TEST_APPROVED_PROJECT_REFS, comma separated (hosted runs only). */
  readonly approvedRefs?: readonly string[];
  /** Same precedence as loadTarget.ts: a denied ref is refused even when it is also approved. */
  readonly deniedRefs?: readonly string[];
}

/** The pooler the G9 workflow connects through (load-rehearsal.yml LOAD_TEST_DB_HOST). */
export const RUSH_HOSTED_DB_HOST = 'aws-1-us-east-2.pooler.supabase.com';
export const RUSH_HOSTED_DB_PORTS: readonly string[] = ['5432', '6543'];
const HOSTED_REF = /^[a-z0-9]{20}$/;

const isLoopback = (host: string): boolean => host === '127.0.0.1' || host === 'localhost';

function parseUrl(url: string, what: string): URL {
  try {
    return new URL(url);
  } catch {
    throw new Error(`${what} is not a valid URL.`);
  }
}

/** The connection parts psql is given. Built once, from a validated URL, so nothing else can route it. */
export interface RushPsqlConnection {
  readonly host: string;
  readonly port: string;
  readonly user: string;
  readonly database: string;
  /** Auth/API origin the admin client uses: derived from the ref for hosted runs. */
  readonly supabaseUrl: string;
  readonly hosted: boolean;
}

/**
 * Validates the database and auth destinations against the approved target and returns the
 * ONLY connection parts the script may use. psql is driven by explicit PGHOST/PGPORT/PGUSER/
 * PGDATABASE (and TLS settings for hosted runs) and never receives the URL, so a query-string
 * override cannot reroute it.
 *
 *  - `local`: every part loopback, auth override required and loopback.
 *  - hosted ref: cloud approval and the ref on the allowlist; no auth override (the auth URL is
 *    derived from the ref); the database URL must equal EXACTLY
 *    `postgresql://postgres.<ref>@<RUSH_HOSTED_DB_HOST>:<5432|6543>/postgres` (no password in the
 *    URL, no query, no fragment, one host), so a host list or any other pooler is refused by
 *    equality rather than by pattern. TLS is verify-full against the pinned CA.
 */
export function assertRushTargetAgrees(config: RushTargetConfig): RushPsqlConnection {
  const { projectRef, dbUrl, supabaseUrlOverride } = config;
  // Denial wins over everything, local included, as in loadTarget.ts.
  if (config.deniedRefs?.includes(projectRef)) {
    throw new Error(`Project ${projectRef} is on LOAD_TEST_DENIED_PROJECT_REFS.`);
  }
  const db = parseUrl(dbUrl, 'SUPABASE_DB_URL');
  if (db.protocol !== 'postgresql:' && db.protocol !== 'postgres:') {
    throw new Error('SUPABASE_DB_URL must be a postgresql:// URL.');
  }
  if (db.search !== '' || db.hash !== '') {
    throw new Error('SUPABASE_DB_URL may not carry query parameters or a fragment.');
  }
  if (projectRef === 'local') {
    if (!isLoopback(db.hostname.toLowerCase())) {
      throw new Error('SUPABASE_DB_URL must be on a loopback address for a local rush run.');
    }
    if (
      !supabaseUrlOverride ||
      !isLoopback(parseUrl(supabaseUrlOverride, 'LOAD_TEST_SUPABASE_URL').hostname.toLowerCase())
    ) {
      throw new Error('LOAD_TEST_SUPABASE_URL must be set to a loopback address.');
    }
    return {
      host: db.hostname.toLowerCase(),
      port: db.port || '5432',
      user: decodeURIComponent(db.username),
      database: decodeURIComponent(db.pathname.replace(/^\//, '')) || 'postgres',
      supabaseUrl: new URL(supabaseUrlOverride).origin,
      hosted: false,
    };
  }
  if (!HOSTED_REF.test(projectRef)) {
    throw new Error(
      'LOAD_TEST_PROJECT_REF must be "local" or a 20 character Supabase project ref.'
    );
  }
  if (!config.cloudApproved) {
    throw new Error('A hosted rush run needs LOAD_TEST_CLOUD_APPROVED=true.');
  }
  if (!config.approvedRefs?.includes(projectRef)) {
    throw new Error(`Project ${projectRef} is not in LOAD_TEST_APPROVED_PROJECT_REFS.`);
  }
  if (supabaseUrlOverride) {
    throw new Error('LOAD_TEST_SUPABASE_URL is only allowed for a local rush run.');
  }
  const port = db.port || '5432';
  const expected = `postgresql://postgres.${projectRef}@${RUSH_HOSTED_DB_HOST}:${port}/postgres`;
  if (
    !RUSH_HOSTED_DB_PORTS.includes(port) ||
    dbUrl.replace(/^postgres:/, 'postgresql:') !== expected
  ) {
    throw new Error(
      `SUPABASE_DB_URL must be exactly postgresql://postgres.${projectRef}@${RUSH_HOSTED_DB_HOST}:<${RUSH_HOSTED_DB_PORTS.join('|')}>/postgres.`
    );
  }
  return {
    host: RUSH_HOSTED_DB_HOST,
    port,
    user: `postgres.${projectRef}`,
    database: 'postgres',
    supabaseUrl: `https://${projectRef}.supabase.co`,
    hosted: true,
  };
}

/**
 * psql environment: explicit parts only, with every inherited PG routing or TLS variable removed.
 * Hosted connections always verify the server certificate against the pinned CA (`caFile`).
 */
export function rushPsqlEnv(
  connection: RushPsqlConnection,
  password: string,
  inherited: NodeJS.ProcessEnv,
  caFile?: string
): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(inherited)) {
    if (!key.toUpperCase().startsWith('PG')) clean[key] = value;
  }
  const env: NodeJS.ProcessEnv = {
    ...clean,
    PGHOST: connection.host,
    PGPORT: connection.port,
    PGUSER: connection.user,
    PGDATABASE: connection.database,
    PGPASSWORD: password,
  };
  if (connection.hosted) {
    if (!caFile) throw new Error('A hosted rush connection needs the pinned CA file.');
    env.PGSSLMODE = 'verify-full';
    env.PGSSLROOTCERT = caFile;
  }
  return env;
}
