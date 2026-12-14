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
/** True only for an address the rush fixture created; cleanup never deletes anything else. */
export function isRushEmail(email: string | undefined | null): boolean {
  return typeof email === 'string' && /^rush-exhibitor-\d{3}@myk9t\.com$/.test(email.toLowerCase());
}

export const RUSH_EMAIL_LIKE = `${RUSH_EMAIL_PREFIX}%@${RUSH_EMAIL_DOMAIN}`;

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

const RUSH_DOG_RANGE = `d.id >= 'a1090000-0000-0000-0034-000000000000'::uuid
        AND d.id <  'a1090000-0000-0000-0035-000000000000'::uuid`;

const RUSH_PEOPLE_IDS = `(SELECT p.id FROM public.people p WHERE lower(p.email) LIKE '${RUSH_EMAIL_LIKE}')`;

/**
 * Cleanup, children first. Money history rows reference the show with RESTRICT or
 * SET NULL, so they are removed by show id before the show goes. Every statement
 * is scoped to the rush show, the rush dog range or the rush email pattern.
 * Auth users are removed afterwards through the admin API (scripts/entry-rush-fixture.ts).
 */
export const RUSH_CLEANUP_STATEMENTS: readonly string[] = [
  `DELETE FROM public.show_payments WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.cart_fulfillment_lines WHERE stripe_checkout_session_id IN (
     SELECT stripe_checkout_session_id FROM public.cart_fulfillments WHERE show_id = '${RUSH_SHOW_ID}'::uuid);`,
  `DELETE FROM public.cart_fulfillments WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.stripe_orders WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.entries WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.shows WHERE id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.clubs WHERE id = '${RUSH_CLUB_ID}'::uuid;`,
  `DELETE FROM public.dog_registrations WHERE dog_id IN (SELECT d.id FROM public.dogs d WHERE ${RUSH_DOG_RANGE});`,
  `DELETE FROM public.dogs d WHERE ${RUSH_DOG_RANGE};`,
  `DELETE FROM public.exhibitor_profiles WHERE person_id IN ${RUSH_PEOPLE_IDS};`,
  `DELETE FROM public.people WHERE lower(email) LIKE '${RUSH_EMAIL_LIKE}';`,
];

export const RUSH_COUNT_LABELS = [
  'entries',
  'show_payments',
  'cart_fulfillments',
  'stripe_orders',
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
  (SELECT count(*) FROM public.entry_carts WHERE show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
     JOIN public.trials t ON t.id = c.trial_id WHERE t.show_id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.shows WHERE id = '${RUSH_SHOW_ID}'::uuid),
  (SELECT count(*) FROM public.clubs WHERE id = '${RUSH_CLUB_ID}'::uuid),
  (SELECT count(*) FROM public.dogs d WHERE ${RUSH_DOG_RANGE}),
  (SELECT count(*) FROM public.people WHERE lower(email) LIKE '${RUSH_EMAIL_LIKE}'),
  (SELECT count(*) FROM auth.users WHERE lower(email) LIKE '${RUSH_EMAIL_LIKE}');`;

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
