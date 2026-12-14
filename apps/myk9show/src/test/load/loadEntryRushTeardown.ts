/**
 * Teardown for a PAID entry-rush rehearsal (MYK9-3024, PR 2 of 3).
 *
 * PR 1's cleanup refuses while the rush show has payment history, because cart fulfilments and
 * their lines are immutable by trigger (migrations 20261004214700, 20261203194700). The owner
 * decided (2026-12-14) that a rehearsal's TEST-MODE payment records are removed by lifting those
 * two triggers for one transaction, only for the rush show, only when every record is Stripe test
 * mode and belongs to a rush exhibitor, then proving zero rows left and both triggers back on.
 * Nothing here refunds anything or calls Stripe's money endpoints.
 *
 * Order matters and is all-or-nothing: the guards run first inside the same transaction, so a
 * refusal changes nothing, and `ALTER TABLE ... DISABLE TRIGGER` is transactional, so any error
 * rolls the triggers back on with everything else.
 */
import {
  RUSH_CLEANUP_STATEMENTS,
  RUSH_CLUB_ID,
  RUSH_DOG_RANGE,
  RUSH_EMAIL_REGEX,
  RUSH_SHOW_ID,
  RUSH_TRIAL_ID,
} from './loadEntryRush';

const RUSH_FULFILMENTS = `(SELECT f.stripe_checkout_session_id FROM public.cart_fulfillments f WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid)`;
const RUSH_CARTS = `(SELECT c.id FROM public.entry_carts c WHERE c.show_id = '${RUSH_SHOW_ID}'::uuid)`;
const RUSH_ORDERS = `(SELECT o.id FROM public.stripe_orders o
   WHERE o.show_id = '${RUSH_SHOW_ID}'::uuid OR o.stripe_checkout_session_id IN ${RUSH_FULFILMENTS})`;
const RUSH_REFUND_REQUESTS = `(SELECT r.id FROM public.refund_requests r
   WHERE r.show_id = '${RUSH_SHOW_ID}'::uuid
      OR r.stripe_checkout_session_id IN ${RUSH_FULFILMENTS}
      OR r.cart_id IN ${RUSH_CARTS})`;
const RUSH_EXHIBITOR_PROFILES = `(SELECT ep.id FROM public.exhibitor_profiles ep
   JOIN public.people p ON p.id = ep.person_id WHERE lower(p.email) ~ '${RUSH_EMAIL_REGEX}')`;
const RUSH_DOGS = `(SELECT d.id FROM public.dogs d WHERE ${RUSH_DOG_RANGE})`;
const TEST_SESSION = `LIKE 'cs\\_test\\_%'`;
/**
 * Ownership is refused unless PROVEN: a predicate that is false or NULL (a missing cart, a null
 * session) both count as "not a rush exhibitor's", never as a pass.
 */
const unproven = (owned: string) => `(${owned}) IS NOT TRUE`;

/** The two triggers lifted, and only these. Verified back on after commit. */
export const RUSH_IMMUTABILITY_TRIGGERS = [
  { table: 'cart_fulfillment_lines', trigger: 'trg_cart_fulfillment_lines_immutable' },
  { table: 'cart_fulfillments', trigger: 'trg_cart_fulfillments_immutable' },
] as const;

/**
 * Refuses (raises, so the transaction aborts with nothing changed) unless every payment record of
 * the rush show is test mode and PROVABLY a rush exhibitor's: a fulfilment by exhibitor, an order
 * or refund request only through a rush fulfilment or a rush exhibitor's cart. Desk payments
 * (show_payments, cash and check only) are never part of a rehearsal, so any is a refusal, as is
 * any cart, entry or waiting dog of the show that is not a rush exhibitor's: if another tester
 * used the published fixture show, a person sorts it out, not this script.
 */
export const RUSH_PAID_TEARDOWN_GUARD = `DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM public.club_stripe_accounts a
              WHERE a.club_id = '${RUSH_CLUB_ID}'::uuid AND a.livemode IS DISTINCT FROM false) THEN
    RAISE EXCEPTION 'rush teardown refused: the rush club has a live-mode Stripe account row';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cart_fulfillments f
              WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid
                AND ${unproven(`f.stripe_checkout_session_id ${TEST_SESSION}
                     AND f.exhibitor_id IN ${RUSH_EXHIBITOR_PROFILES}`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: a fulfilment is not test mode or not a rush exhibitor''s';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entry_carts c
              WHERE c.show_id = '${RUSH_SHOW_ID}'::uuid
                AND ${unproven(`c.exhibitor_id IN ${RUSH_EXHIBITOR_PROFILES}`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: a cart on the rush show is not a rush exhibitor''s';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entries e
              WHERE e.show_id = '${RUSH_SHOW_ID}'::uuid AND ${unproven(`e.dog_id IN ${RUSH_DOGS}`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: an entry on the rush show is not a rush dog''s';
  END IF;
  IF EXISTS (SELECT 1 FROM public.waitlist_entries w JOIN public.classes c ON c.id = w.class_id
              WHERE c.trial_id = '${RUSH_TRIAL_ID}'::uuid AND ${unproven(`w.dog_id IN ${RUSH_DOGS}`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: a waiting dog on the rush show is not a rush dog';
  END IF;
  IF EXISTS (SELECT 1 FROM public.show_payments p WHERE p.show_id = '${RUSH_SHOW_ID}'::uuid) THEN
    RAISE EXCEPTION 'rush teardown refused: the rush show has desk (cash/check) payments; a rehearsal never records any';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stripe_orders o
              WHERE o.id IN ${RUSH_ORDERS}
                AND ${unproven(`o.stripe_checkout_session_id ${TEST_SESSION}
                     AND o.stripe_checkout_session_id IN ${RUSH_FULFILMENTS}`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: an order is not from a rush exhibitor''s test-mode checkout';
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_requests r
              WHERE r.id IN ${RUSH_REFUND_REQUESTS}
                AND ${unproven(`r.stripe_checkout_session_id ${TEST_SESSION}
                     AND (r.stripe_checkout_session_id IN ${RUSH_FULFILMENTS}
                          OR r.cart_id IN ${RUSH_CARTS})`)}) THEN
    RAISE EXCEPTION 'rush teardown refused: a refund request is not from a rush exhibitor''s test-mode checkout';
  END IF;
  IF EXISTS (SELECT 1 FROM public.refund_request_attempts a WHERE a.request_id IN ${RUSH_REFUND_REQUESTS}) THEN
    RAISE EXCEPTION 'rush teardown refused: someone attempted a refund on a rush request; leave it for a person';
  END IF;
  IF EXISTS (SELECT 1 FROM public.stripe_order_refunds x WHERE x.order_id IN ${RUSH_ORDERS}) THEN
    RAISE EXCEPTION 'rush teardown refused: a rush order has a recorded refund; leave it for a person';
  END IF;
  IF EXISTS (SELECT 1 FROM public.entry_carts c
              WHERE c.show_id = '${RUSH_SHOW_ID}'::uuid AND c.status = 'fulfilling') THEN
    RAISE EXCEPTION 'rush teardown refused: a cart is still mid-fulfilment; wait for the webhooks to drain';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cart_fulfillments f
              WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid AND f.completed_at IS NULL) THEN
    RAISE EXCEPTION 'rush teardown refused: a fulfilment never completed; reconcile before teardown';
  END IF;
END
$guard$;`;

/**
 * Payment history, children first, between the trigger lift and its restore. Every statement is
 * scoped to the rush show, its carts or its fulfilment sessions, all proven rush-owned by the
 * guard. Desk payments are never deleted: the guard refuses while any exists.
 */
export const RUSH_PAYMENT_HISTORY_DELETES: readonly string[] = [
  `DELETE FROM public.refund_requests WHERE id IN ${RUSH_REFUND_REQUESTS};`,
  `DELETE FROM public.stripe_orders WHERE id IN ${RUSH_ORDERS};`,
  `DELETE FROM public.cart_fulfillment_lines WHERE stripe_checkout_session_id IN ${RUSH_FULFILMENTS};`,
  `DELETE FROM public.cart_fulfillments WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
];

/** Carts (their items, holds and leases cascade) and waiting rows, before PR 1's statements. */
export const RUSH_CART_AND_WAITLIST_DELETES: readonly string[] = [
  `DELETE FROM public.entry_carts WHERE show_id = '${RUSH_SHOW_ID}'::uuid;`,
  `DELETE FROM public.waitlist_entries w USING public.classes c
     WHERE c.id = w.class_id AND c.trial_id = '${RUSH_TRIAL_ID}'::uuid;`,
];

/**
 * The guard alone, in a transaction that changes nothing: run before teardown touches Stripe, so
 * a show someone else used is refused before any of their checkouts could be expired.
 */
export function rushTeardownPreflightScript(): string {
  return ['BEGIN READ ONLY;', RUSH_PAID_TEARDOWN_GUARD, 'ROLLBACK;'].join('\n');
}

/** The whole teardown as one script for `psql -v ON_ERROR_STOP=1 --single-transaction`. */
export function rushPaidTeardownScript(): string {
  const lift = RUSH_IMMUTABILITY_TRIGGERS.map(
    ({ table, trigger }) => `ALTER TABLE public.${table} DISABLE TRIGGER ${trigger};`
  );
  const restore = RUSH_IMMUTABILITY_TRIGGERS.map(
    ({ table, trigger }) => `ALTER TABLE public.${table} ENABLE TRIGGER ${trigger};`
  );
  return [
    // Fail fast rather than queue behind app traffic holding the money tables.
    `SET LOCAL lock_timeout = '10s';`,
    RUSH_PAID_TEARDOWN_GUARD,
    ...lift,
    ...RUSH_PAYMENT_HISTORY_DELETES,
    ...restore,
    ...RUSH_CART_AND_WAITLIST_DELETES,
    ...RUSH_CLEANUP_STATEMENTS,
  ].join('\n');
}

/**
 * After commit: both triggers enabled (`O` = fires in origin and local sessions), one row each.
 * Output is `<trigger>|<tgenabled>` per line.
 */
export const RUSH_TRIGGER_STATE_SQL = `SELECT t.tgname::text || '|' || t.tgenabled::text
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND NOT t.tgisinternal
   AND t.tgname IN (${RUSH_IMMUTABILITY_TRIGGERS.map(t => `'${t.trigger}'`).join(', ')})
 ORDER BY t.tgname;`;

/** Empty when both immutability triggers are present and enabled. */
export function rushTriggerProblems(output: string): string[] {
  const seen = new Map<string, string>();
  for (const line of output
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)) {
    const [name, state] = line.split('|');
    seen.set(name, state);
  }
  return RUSH_IMMUTABILITY_TRIGGERS.flatMap(({ trigger }) => {
    const state = seen.get(trigger);
    if (state === undefined) return [`${trigger} is missing`];
    if (state !== 'O') return [`${trigger} is not enabled (tgenabled=${state})`];
    return [];
  });
}

/**
 * Every Checkout Session the rush show's carts and fulfilments point at, so teardown can expire
 * any that is still open before deleting (a late payment on a deleted cart would otherwise queue
 * a stray refund request), and refuse on any Stripe calls paid that has no fulfilment yet.
 * One `<session id>|<has a fulfilment: true/false>` per line.
 */
export const RUSH_SESSION_IDS_SQL = `SELECT s || '|' || (s IN (SELECT f.stripe_checkout_session_id
                                        FROM public.cart_fulfillments f))::text
  FROM (
  SELECT c.stripe_checkout_session_id AS s FROM public.entry_carts c
   WHERE c.show_id = '${RUSH_SHOW_ID}'::uuid AND c.stripe_checkout_session_id IS NOT NULL
  UNION
  SELECT f.stripe_checkout_session_id FROM public.cart_fulfillments f
   WHERE f.show_id = '${RUSH_SHOW_ID}'::uuid
) ids ORDER BY s;`;

const TEST_SESSION_ID = /^cs_test_[A-Za-z0-9]+$/;

export interface RushSessionRow {
  readonly id: string;
  readonly fulfilled: boolean;
}

/** Parses RUSH_SESSION_IDS_SQL output; any non-test id is a refusal, not a skip. */
export function parseRushSessionIds(output: string): RushSessionRow[] {
  const rows = output
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const [id, fulfilled, ...rest] = line.split('|');
      if (rest.length > 0 || !['true', 'false'].includes(fulfilled ?? '')) {
        throw new Error(`Rush teardown refused: unreadable session row "${line}".`);
      }
      return { id, fulfilled: fulfilled === 'true' };
    });
  const live = rows.filter(row => !TEST_SESSION_ID.test(row.id));
  if (live.length > 0) {
    throw new Error(
      `Rush teardown refused: ${live.length} checkout session id(s) are not Stripe test mode.`
    );
  }
  return rows;
}

/** The only Stripe key teardown accepts: a sandbox secret key. Never logged. */
export function assertStripeTestKey(key: string | undefined): string {
  const trimmed = key?.trim();
  if (!trimmed) throw new Error('STRIPE_TEST_SECRET_KEY is required for a paid rush teardown.');
  if (!trimmed.startsWith('sk_test_')) {
    throw new Error('STRIPE_TEST_SECRET_KEY is not a Stripe test-mode (sk_test_) key.');
  }
  return trimmed;
}

export type RushSessionState = 'open' | 'complete' | 'expired';

export interface RushSessionReadout {
  readonly id: string;
  readonly status: RushSessionState;
  readonly livemode: boolean;
}

/**
 * What teardown does with each session Stripe reports: expire an open one (no money moves; the
 * hold is released), leave expired ones and fulfilled complete ones. A live-mode answer is a
 * refusal, and so is a complete (paid) session with no fulfilment: its webhook has not landed,
 * and deleting the cart now would strand the payment.
 */
export function rushSessionAction(
  session: RushSessionReadout,
  fulfilled: boolean
): 'expire' | 'leave' {
  if (session.livemode) {
    throw new Error(`Rush teardown refused: Stripe says ${session.id} is live mode.`);
  }
  if (session.status === 'complete' && !fulfilled) {
    throw new Error(
      `Rush teardown refused: ${session.id} is paid on Stripe but has no fulfilment yet; wait for its webhook, then reconcile.`
    );
  }
  return session.status === 'open' ? 'expire' : 'leave';
}
