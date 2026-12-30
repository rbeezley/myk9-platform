// @vitest-environment node
/**
 * MYK9-1394: runs the real `stripe-payment-link` handler (not its source text)
 * against a stubbed Deno runtime, Supabase client and Stripe SDK. Every caller
 * must pass the JWT + role check; the shared CRON_SECRET is not a credential
 * here, and the function never reads it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const CRON_SECRET_VALUE = 'cron-secret-value-for-test';
const SECRETARY_TOKEN = 'secretary-jwt';
const SECRETARY_ID = '11111111-1111-4111-8111-111111111111';
const SHOW_ID = '22222222-2222-4222-8222-222222222222';
const CLUB_ID = '33333333-3333-4333-8333-333333333333';
const ENTRY_ID = '44444444-4444-4444-8444-444444444444';
const ORIGIN = 'https://myk9show.com';

const ENV: Record<string, string> = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  SUPABASE_ANON_KEY: 'anon-key',
  STRIPE_SECRET_KEY: 'sk_test_example',
  CRON_SECRET: CRON_SECRET_VALUE,
};

type Handler = (req: Request) => Promise<Response>;
type Result = { data: unknown; error: unknown };

const h = vi.hoisted(() => ({
  /** Every env name the function asked for, including at module load; never cleared. */
  envReads: [] as string[],
  getUser: vi.fn(),
  rpc: vi.fn(),
  tableResults: new Map<string, () => { data: unknown; error: unknown }>(),
  inserts: [] as Array<{ table: string; row: unknown }>,
  sessionsCreate: vi.fn(),
  sessionsRetrieve: vi.fn(),
  sessionsExpire: vi.fn(),
  /** Every `.update(...)` the function sent, and what each one answers. */
  updates: [] as Array<{ table: string; values: unknown }>,
  updateResult: { data: null, error: null } as Result,
  /** MYK9-2451: another holder has the show's money lock (and it has not expired). */
  lockHeld: false,
  lockInserts: [] as unknown[],
  lockReleases: 0,
  handler: null as null | ((req: Request) => Promise<Response>),
}));

/** A chainable PostgREST stand-in: every filter returns itself, awaiting yields the table's result. */
function queryBuilder(table: string) {
  const result = (): Result => h.tableResults.get(table)?.() ?? { data: null, error: null };
  const builder: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'gt', 'overlaps']) {
    builder[method] = () => builder;
  }
  builder.update = (values: unknown) => {
    if (table !== 'card_page_reservations') h.updates.push({ table, values });
    const updateBuilder: Record<string, unknown> = {};
    for (const method of ['eq', 'lt', 'select']) updateBuilder[method] = () => updateBuilder;
    // MYK9-3780: tying the reservation to its page answers the row it wrote.
    const answer =
      table === 'card_page_reservations'
        ? { data: [{ page_id: 'page' }], error: null }
        : h.updateResult;
    updateBuilder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(answer).then(resolve, reject);
    return updateBuilder;
  };
  builder.maybeSingle = async () => result();
  builder.single = async () => result();
  builder.insert = (row: unknown) => {
    // MYK9-2451: the show money lock is its own table; a held lock answers 23505.
    if (table === 'show_money_locks') {
      h.lockInserts.push(row);
      const error = h.lockHeld ? { code: '23505', message: 'duplicate key' } : null;
      return { select: () => ({ single: async () => ({ error }) }) };
    }
    h.inserts.push({ table, row });
    return Promise.resolve({ error: null });
  };
  builder.lt = () => builder;
  builder.delete = () => {
    if (table === 'show_money_locks') h.lockReleases += 1;
    const deleteBuilder: Record<string, unknown> = { eq: () => deleteBuilder };
    deleteBuilder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null }).then(resolve, reject);
    return deleteBuilder;
  };
  builder.then = (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
    Promise.resolve(result()).then(resolve, reject);
  return builder;
}

vi.mock('jsr:@supabase/functions-js/edge-runtime.d.ts', () => ({}));
vi.mock('npm:@supabase/supabase-js@2.49.1', () => ({
  createClient: () => ({
    auth: { getUser: h.getUser },
    rpc: h.rpc,
    from: (table: string) => queryBuilder(table),
  }),
}));
vi.mock('npm:stripe@17.7.0', () => ({
  default: class {
    checkout = {
      sessions: {
        create: h.sessionsCreate,
        retrieve: h.sessionsRetrieve,
        expire: h.sessionsExpire,
      },
    };
  },
}));

function post(headers: Record<string, string>): Request {
  return new Request('https://example.supabase.co/functions/v1/stripe-payment-link', {
    method: 'POST',
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    body: JSON.stringify({
      entry_ids: [ENTRY_ID],
      success_url: `${ORIGIN}/pay/success`,
      cancel_url: `${ORIGIN}/pay/cancel`,
    }),
  });
}

function run(req: Request): Promise<Response> {
  const handler = h.handler as Handler | null;
  if (!handler) throw new Error('stripe-payment-link did not register a Deno.serve handler');
  return handler(req);
}

beforeAll(async () => {
  vi.stubGlobal('Deno', {
    env: {
      get: (name: string) => {
        h.envReads.push(name);
        return ENV[name];
      },
    },
    serve: (fn: Handler) => {
      h.handler = fn;
    },
  });
  // A computed specifier keeps the app's tsc from following the import into a
  // Deno module (npm: specifiers, the Deno global); vitest still loads it with the mocks above.
  const functionModule = '../../../supabase/functions/stripe-payment-link/index.ts';
  await import(/* @vite-ignore */ functionModule);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  h.getUser.mockReset();
  h.rpc.mockReset();
  h.sessionsCreate.mockReset();
  h.sessionsRetrieve.mockReset();
  h.sessionsExpire.mockReset();
  h.inserts.length = 0;
  h.updates.length = 0;
  h.updateResult = { data: null, error: null };
  h.tableResults.clear();
  h.lockHeld = false;
  h.lockInserts.length = 0;
  h.lockReleases = 0;

  h.getUser.mockImplementation(async (token: string) =>
    token === SECRETARY_TOKEN
      ? { data: { user: { id: SECRETARY_ID } }, error: null }
      : { data: { user: null }, error: { message: 'invalid JWT' } }
  );
  h.rpc.mockImplementation(async (fn: string) => ({
    data:
      fn === 'reserve_card_page' ? { outcome: 'reserved', classes: 1 } : fn === 'is_show_secretary',
    error: null,
  }));
  h.sessionsCreate.mockResolvedValue({ id: 'cs_test_1', url: 'https://checkout.stripe.test/cs_1' });

  h.tableResults.set('entries', () => ({
    data: [
      {
        id: ENTRY_ID,
        payment_status: 'pending',
        entry_status: 'pending',
        entry_fee: 30,
        junior_fee_declared: false,
        junior_fee_override_by: null,
        dog: { call_name: 'Rex' },
        class: { name: 'Novice Container', entry_fee: 30 },
        show: {
          id: SHOW_ID,
          club_id: CLUB_ID,
          name: 'Fall Trial',
          organization: 'AKC',
          pre_entry_fee: null,
          day_of_show_fee: null,
          junior_handler_fee: null,
          start_date: '2099-10-10',
          trials: [{ id: 't1', date: '2099-10-10', timezone: 'America/Chicago' }],
        },
      },
    ],
    error: null,
  }));
  h.tableResults.set('club_stripe_accounts', () => ({
    data: { payouts_enabled: true },
    error: null,
  }));
  h.tableResults.set('entry_payment_links', () => ({ data: [], error: null }));
});

describe('stripe-payment-link caller authentication (MYK9-1394)', () => {
  it('refuses the shared cron secret without a JWT', async () => {
    const res = await run(post({ 'x-function-secret': CRON_SECRET_VALUE }));

    expect(res.status).toBe(401);
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });

  it('never reads CRON_SECRET from the environment', async () => {
    await run(post({ 'x-function-secret': CRON_SECRET_VALUE }));
    await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    // Positive control: the recorder saw the module-load reads.
    expect(h.envReads).toContain('STRIPE_SECRET_KEY');
    expect(h.envReads).not.toContain('CRON_SECRET');
  });

  it('does not advertise x-function-secret to browsers', async () => {
    const res = await run(
      new Request('https://example.supabase.co/functions/v1/stripe-payment-link', {
        method: 'OPTIONS',
        headers: { origin: ORIGIN },
      })
    );

    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).not.toContain('x-function-secret');
  });

  it('creates the link for an authenticated show secretary and records who issued it', async () => {
    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(200);
    expect(h.getUser).toHaveBeenCalledWith(SECRETARY_TOKEN);
    expect(h.rpc).toHaveBeenCalledWith('is_show_secretary', { check_show_id: SHOW_ID });
    expect(h.sessionsCreate).toHaveBeenCalledTimes(1);
    expect(h.inserts).toEqual([
      expect.objectContaining({
        table: 'entry_payment_links',
        row: expect.objectContaining({ created_by: SECRETARY_ID, entry_ids: [ENTRY_ID] }),
      }),
    ]);
  });

  it('lets an exhibitor with a JWT claim their own active waitlist offer', async () => {
    h.rpc.mockImplementation(async (fn: string) => ({
      data: fn === 'reserve_card_page' ? { outcome: 'reserved', classes: 1 } : false,
      error: null,
    }));
    h.tableResults.set('exhibitor_profiles', () => ({ data: { id: 'exhibitor-1' }, error: null }));
    h.tableResults.set('waitlist_entries', () => ({
      data: [{ promoted_entry_id: ENTRY_ID }],
      error: null,
    }));

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(200);
    expect(h.sessionsCreate).toHaveBeenCalledTimes(1);
  });

  it('answers a failed club account lookup with a retryable 500 and makes no link (MYK9-2193)', async () => {
    h.tableResults.set('club_stripe_accounts', () => ({
      data: null,
      error: { message: 'connection reset', code: '08006' },
    }));

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: "We could not check the club's payment account. Please try again.",
    });
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });

  it('keeps the payouts-off 403 when the lookup worked and payouts are off (MYK9-2193)', async () => {
    h.tableResults.set('club_stripe_accounts', () => ({
      data: { payouts_enabled: false },
      error: null,
    }));

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: "This club's payment account is not set up to receive online entry fees.",
    });
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });

  it('refuses a JWT caller who holds no role and no waitlist offer, even with the cron secret', async () => {
    h.rpc.mockResolvedValue({ data: false, error: null });
    h.tableResults.set('exhibitor_profiles', () => ({ data: null, error: null }));

    const res = await run(
      post({ Authorization: `Bearer ${SECRETARY_TOKEN}`, 'x-function-secret': CRON_SECRET_VALUE })
    );

    expect(res.status).toBe(403);
    expect(h.sessionsCreate).not.toHaveBeenCalled();
  });
});

describe('stripe-payment-link closing a prior link (MYK9-2448)', () => {
  const PRIOR = { id: 'link-prior', stripe_checkout_session_id: 'cs_prior' };
  const NOT_CLOSED = { error: 'Could not close an existing payment link. Please try again.' };
  const expiredWrite = {
    table: 'entry_payment_links',
    values: expect.objectContaining({ status: 'expired' }),
  };

  beforeEach(() => {
    h.tableResults.set('entry_payment_links', () => ({ data: [PRIOR], error: null }));
  });

  function failTheExpireWrite() {
    h.updateResult = { data: null, error: { message: 'connection reset', code: '08006' } };
  }

  it('makes the new link once the prior one is recorded expired (positive control)', async () => {
    h.sessionsRetrieve.mockResolvedValue({ status: 'open', payment_status: 'unpaid' });
    h.sessionsExpire.mockResolvedValue({});

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(200);
    expect(h.updates).toEqual([expiredWrite]);
    expect(h.sessionsCreate).toHaveBeenCalledTimes(1);
  });

  it('refuses when a prior session Stripe already closed cannot be recorded expired', async () => {
    h.sessionsRetrieve.mockResolvedValue({ status: 'expired', payment_status: 'unpaid' });
    failTheExpireWrite();

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(NOT_CLOSED);
    expect(h.updates).toEqual([expiredWrite]);
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });

  it('refuses when the recheck after a failed expire finds it closed but the write fails', async () => {
    h.sessionsRetrieve
      .mockResolvedValueOnce({ status: 'open', payment_status: 'unpaid' })
      .mockResolvedValueOnce({ status: 'expired', payment_status: 'unpaid' });
    h.sessionsExpire.mockRejectedValue(new Error('session is not open'));
    failTheExpireWrite();

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(NOT_CLOSED);
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });

  it('refuses when Stripe expired the prior session but the write fails', async () => {
    h.sessionsRetrieve.mockResolvedValue({ status: 'open', payment_status: 'unpaid' });
    h.sessionsExpire.mockResolvedValue({});
    failTheExpireWrite();

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual(NOT_CLOSED);
    expect(h.sessionsExpire).toHaveBeenCalledWith('cs_prior');
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
  });
});

describe('stripe-payment-link one link per show at a time (MYK9-2451)', () => {
  it('takes the show money lock before making the link and releases it after', async () => {
    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(200);
    expect(h.lockInserts).toEqual([
      expect.objectContaining({ show_id: SHOW_ID, holder: 'stripe-payment-link' }),
    ]);
    expect(h.lockReleases).toBe(1);
  });

  it('refuses with 409 and makes no link while another request holds the lock', async () => {
    h.lockHeld = true;

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'Another payment task for this show is running. Try again in a moment.',
    });
    expect(h.sessionsRetrieve).not.toHaveBeenCalled();
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
    expect(h.lockReleases).toBe(0);
  });

  it('releases the lock when a prior link refuses the request', async () => {
    h.tableResults.set('entry_payment_links', () => ({
      data: [{ id: 'link-prior', stripe_checkout_session_id: 'cs_prior' }],
      error: null,
    }));
    h.sessionsRetrieve.mockResolvedValue({ status: 'complete', payment_status: 'paid' });

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(409);
    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.lockReleases).toBe(1);
  });

  it('releases the lock when Stripe throws while making the link', async () => {
    h.sessionsCreate.mockRejectedValue(new Error('stripe down'));

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(h.lockReleases).toBe(1);
  });
});

describe('stripe-payment-link unexpected errors (MYK9-2448, MP-20)', () => {
  it('answers with a generic sentence, never the raw error text', async () => {
    h.sessionsCreate.mockRejectedValue(
      new Error('No such checkout.session: cs_live_secret; request req_internal')
    );

    const res = await run(post({ Authorization: `Bearer ${SECRETARY_TOKEN}` }));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({
      error: 'Could not create the payment link. Please try again.',
    });
  });
});

// MYK9-3758: money already held on the entry form is never charged again.
describe('stripe-payment-link charges only what the entry form still owes (MYK9-3758)', () => {
  const FORM_ID = '55555555-5555-4555-8555-555555555555';
  const SIBLING_ID = '66666666-6666-4666-8666-666666666666';
  const THIRD_ID = '77777777-7777-4777-8777-777777777777';

  /** Three $30 classes on one form ($90), all still reading `pending`. */
  function threeClassForm(form: Record<string, unknown>) {
    const priced = (h.tableResults.get('entries')!().data as Record<string, unknown>[])[0];
    const entries = [ENTRY_ID, SIBLING_ID, THIRD_ID].map(id => ({
      ...priced,
      id,
      registration_id: FORM_ID,
      moved_from_entry_id: null,
      stripe_payment_intent_id: null,
      card_paid: false,
      refund_amount: null,
      deleted_at: null,
    }));
    h.tableResults.set('entries', () => ({ data: entries, error: null }));
    h.tableResults.set('enrollments', () => ({
      data: [
        {
          id: FORM_ID,
          total_amount: 9000,
          paid_amount: 0,
          refund_amount: null,
          card_covered_cents: 0,
          entries,
          ...form,
        },
      ],
      error: null,
    }));
  }

  const allThree = () =>
    new Request('https://example.supabase.co/functions/v1/stripe-payment-link', {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        Authorization: `Bearer ${SECRETARY_TOKEN}`,
      },
      body: JSON.stringify({
        entry_ids: [ENTRY_ID, SIBLING_ID, THIRD_ID],
        success_url: `${ORIGIN}/pay/success`,
        cancel_url: `${ORIGIN}/pay/cancel`,
      }),
    });

  it('never charges $90 for a $90 form that already holds $60', async () => {
    threeClassForm({ paid_amount: 60 });

    const res = await run(allThree());

    expect(h.sessionsCreate).not.toHaveBeenCalled();
    expect(h.inserts).toEqual([]);
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: 'This entry form already has money recorded and owes less than these class fees.',
    });
  });

  it('charges the $90 when the form holds nothing (positive control)', async () => {
    threeClassForm({});

    const res = await run(allThree());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(expect.objectContaining({ subtotal_cents: 9000 }));
  });

  // MYK9-3780: a Finish Payment page is open for the same money.
  describe('while another card page holds the money (MYK9-3780)', () => {
    const reserveAnswers = (...answers: unknown[]) =>
      h.rpc.mockImplementation(async (fn: string) => ({
        data: fn === 'reserve_card_page' ? answers.shift() : fn === 'is_show_secretary',
        error: null,
      }));

    it('closes that page at Stripe before it makes the link', async () => {
      threeClassForm({});
      reserveAnswers(
        { outcome: 'conflict', session_id: 'cs_cart' },
        { outcome: 'reserved', classes: 1 }
      );
      h.sessionsRetrieve.mockResolvedValue({ id: 'cs_cart', status: 'open' });

      const res = await run(allThree());

      expect(res.status).toBe(200);
      expect(h.sessionsExpire).toHaveBeenCalledWith('cs_cart');
      expect(h.sessionsExpire.mock.invocationCallOrder[0]).toBeLessThan(
        h.sessionsCreate.mock.invocationCallOrder[0]
      );
      expect(h.rpc).toHaveBeenCalledWith(
        'reserve_card_page',
        expect.objectContaining({
          p_lines: [ENTRY_ID, SIBLING_ID, THIRD_ID].map(entry_id => ({
            entry_id,
            amount_cents: 3000,
          })),
        })
      );
    });

    it('makes no link when that page was just paid', async () => {
      threeClassForm({});
      reserveAnswers({ outcome: 'conflict', session_id: 'cs_cart' });
      h.sessionsRetrieve.mockResolvedValue({
        id: 'cs_cart',
        status: 'complete',
        payment_status: 'paid',
      });

      const res = await run(allThree());

      expect(res.status).toBe(409);
      expect((await res.json()).error).toContain('just completed');
      expect(h.sessionsCreate).not.toHaveBeenCalled();
      expect(h.inserts).toEqual([]);
    });
  });
});
