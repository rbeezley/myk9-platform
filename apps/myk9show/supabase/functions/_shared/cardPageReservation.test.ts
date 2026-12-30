// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CardPageRefusedError,
  openReservedCardPage,
  reserveOpenCardPage,
  type CardPageDeps,
} from './cardPageReservation';

const lines = [{ entryId: 'entry-a', cents: 3000 }];
type Answer = { data?: unknown; error?: unknown };

/** Records what the module asks, in order; each answer is set per test. */
function world({
  reserve = [{ data: { outcome: 'reserved', classes: 1 } }],
  tie = { data: [{ page_id: 'p' }] },
  free = {},
  unlink = {},
}: { reserve?: Answer[]; tie?: Answer; free?: Answer; unlink?: Answer } = {}) {
  const log: string[] = [];
  const reserveArgs: Record<string, unknown>[] = [];
  const answers = [...reserve];
  const write = (name: string, answer: Answer) => {
    const filters: string[] = [];
    const chain = {
      eq: (column: string, value: string) => {
        filters.push(column === 'page_id' ? 'page_id' : `${column}=${value}`);
        return chain;
      },
      neq: (column: string, value: string) => {
        filters.push(`${column}!=${value}`);
        return chain;
      },
      select: () => chain,
      then: (done: (a: Answer) => unknown) => {
        log.push(`${name} ${filters.join(',')}`);
        return Promise.resolve({ data: null, error: null, ...answer }).then(done);
      },
    };
    return chain;
  };
  const retrieve = vi.fn<CardPageDeps['sessions']['retrieve']>();
  const expire = vi.fn(async (id: string): Promise<unknown> => log.push(`expire ${id}`));
  const deps: CardPageDeps = {
    db: {
      rpc: async (_fn: string, args: Record<string, unknown>) => {
        reserveArgs.push(args);
        log.push('reserve');
        return { data: null, error: null, ...answers.shift() };
      },
      from: (table: string) => ({
        update: () =>
          table === 'entry_payment_links'
            ? write('close link', {})
            : table === 'entry_carts'
              ? write('unlink cart', unlink)
              : write('tie', tie),
        delete: () => write('free', free),
      }),
    },
    sessions: { retrieve, expire },
  };
  const open = vi.fn(async () => {
    log.push('open');
    return { id: 'cs_new' };
  });
  return { deps, log, retrieve, expire, open, reserveArgs };
}
const conflict: Answer = { data: { outcome: 'conflict', session_id: 'cs_old' } };
const reserved: Answer = { data: { outcome: 'reserved', classes: 1 } };
const refusalOf = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (e: unknown) => e
  );
  expect(error).toBeInstanceOf(CardPageRefusedError);
  return (error as CardPageRefusedError).refusal;
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('opening a card page', () => {
  it('reserves the money first and ties the reservation to the page', async () => {
    const w = world();
    expect(await openReservedCardPage(w.deps, lines, w.open)).toEqual({ id: 'cs_new' });
    expect(w.log).toEqual(['reserve', 'open', 'tie page_id']);
    expect(w.reserveArgs[0]).toMatchObject({
      p_lines: [{ entry_id: 'entry-a', amount_cents: 3000 }],
      p_session_id: null,
    });
  });

  it('reserves nothing for a cart of new classes', async () => {
    const w = world();
    await openReservedCardPage(w.deps, [], w.open);
    expect(w.log).toEqual(['open']);
  });

  it('closes the older page at Stripe, frees its money, then opens', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'open' });
    await openReservedCardPage(w.deps, lines, w.open);
    expect(w.log).toEqual([
      'reserve',
      'expire cs_old',
      'close link stripe_checkout_session_id=cs_old,status=open',
      'unlink cart stripe_checkout_session_id=cs_old',
      'free stripe_checkout_session_id=cs_old',
      'reserve',
      'open',
      'tie page_id',
    ]);
  });

  it.each([
    ['Stripe says it expired', { id: 'cs_old', status: 'expired' }],
    [
      'its delayed payment was refused',
      {
        id: 'cs_old',
        status: 'complete',
        payment_status: 'unpaid',
        payment_intent: { status: 'requires_payment_method' },
      },
    ],
  ])('replaces an older page once %s', async (_name, page) => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue(page);
    await openReservedCardPage(w.deps, lines, w.open);
    expect(w.expire).not.toHaveBeenCalled();
    expect(w.open).toHaveBeenCalledOnce();
  });

  it('replaces a page this Stripe account does not have', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockRejectedValue({ code: 'resource_missing' });
    await openReservedCardPage(w.deps, lines, w.open);
    expect(w.open).toHaveBeenCalledOnce();
  });

  it('replaces a paid page once its payment was refunded in full', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({
      id: 'cs_old',
      status: 'complete',
      payment_status: 'paid',
      payment_intent: { status: 'succeeded', latest_charge: { refunded: true } },
    });
    await openReservedCardPage(w.deps, lines, w.open);
    expect(w.open).toHaveBeenCalledOnce();
  });

  it.each([
    ['paid', { payment_status: 'paid', payment_intent: { status: 'succeeded' } }],
    ['still settling', { payment_status: 'unpaid', payment_intent: { status: 'processing' } }],
  ])('opens nothing while the older payment is %s', async (_name, page) => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'complete', ...page });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('paid');
    expect(w.log).toEqual(['reserve']);
  });

  it('sees a payment that lands between reading the older page and closing it', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve
      .mockResolvedValueOnce({ id: 'cs_old', status: 'open' })
      .mockResolvedValueOnce({ id: 'cs_old', status: 'complete', payment_status: 'paid' });
    w.expire.mockRejectedValue(new Error('not open'));
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('paid');
    expect(w.open).not.toHaveBeenCalled();
  });

  it('keeps the older reservation when Stripe does not answer', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockRejectedValue(new Error('timeout'));
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('unavailable');
    expect(w.log).toEqual(['reserve']);
  });

  it.each([
    ['not_due', { data: { outcome: 'not_due' } }],
    ['over_due', { data: { outcome: 'over_due' } }],
    ['opening', { data: { outcome: 'opening' } }],
    ['unavailable', { error: { message: 'connection reset' } }],
    ['unavailable', { data: { outcome: 'surprise' } }],
  ])('opens nothing on %s', async (refusal, answer) => {
    const w = world({ reserve: [answer] });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe(refusal);
    expect(w.open).not.toHaveBeenCalled();
  });

  it("leaves the paying cart's own link alone", async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'expired' });
    await openReservedCardPage({ ...w.deps, ownCartId: 'cart-1' }, lines, w.open);
    expect(w.log).toContain('unlink cart stripe_checkout_session_id=cs_old,id!=cart-1');
  });

  it('keeps the older reservation when its cart cannot be unlinked', async () => {
    const w = world({ reserve: [conflict, reserved], unlink: { error: { message: 'down' } } });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'expired' });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('unavailable');
    expect(w.log.some(step => step.startsWith('free'))).toBe(false);
  });

  it.each([
    ['opens after closing twelve pages', 12, null],
    ['gives up at a thirteenth', 13, 'unavailable'],
  ])('%s', async (_name, pages, refusal) => {
    const w = world({ reserve: [...Array.from({ length: pages }, () => conflict), reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'open' });
    const work = openReservedCardPage(w.deps, lines, w.open);
    if (refusal) expect(await refusalOf(work)).toBe(refusal);
    else await expect(work).resolves.toEqual({ id: 'cs_new' });
    expect(w.expire).toHaveBeenCalledTimes(12);
  });

  it('stops when the older reservation cannot be freed', async () => {
    const w = world({ reserve: [conflict, reserved], free: { error: { message: 'down' } } });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'expired' });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('unavailable');
    expect(w.open).not.toHaveBeenCalled();
  });

  it('closes its own page when another request dropped part of its reservation', async () => {
    const w = world({ reserve: [{ data: { outcome: 'reserved', classes: 2 } }] });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('unavailable');
    expect(w.expire).toHaveBeenCalledWith('cs_new');
  });

  it('gives the money back when Stripe opens no page', async () => {
    const w = world();
    w.open.mockRejectedValue(new Error('stripe down'));
    await expect(openReservedCardPage(w.deps, lines, w.open)).rejects.toThrow('stripe down');
    expect(w.log).toEqual(['reserve', 'free page_id']);
  });

  it.each([
    ['lapsed', { data: [] }],
    ['could not be written', { error: { message: 'down' } }],
  ])('closes its own page when the reservation %s', async (_name, tie) => {
    const w = world({ tie });
    expect(await refusalOf(openReservedCardPage(w.deps, lines, w.open))).toBe('unavailable');
    expect(w.expire).toHaveBeenCalledWith('cs_new');
  });
});

describe('handing out a page that is already open', () => {
  it('reserves under that page, closing any other', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_old', status: 'open' });
    await reserveOpenCardPage(w.deps, lines, 'cs_mine');
    expect(w.reserveArgs.map(args => args.p_session_id)).toEqual(['cs_mine', 'cs_mine']);
    expect(w.expire).toHaveBeenCalledWith('cs_old');
  });

  it('does not close the newer page that already closed this one', async () => {
    const w = world({ reserve: [conflict, reserved] });
    w.retrieve.mockResolvedValue({ id: 'cs_mine', status: 'expired' });
    expect(await refusalOf(reserveOpenCardPage(w.deps, lines, 'cs_mine'))).toBe('opening');
    expect(w.expire).not.toHaveBeenCalled();
  });

  it.each([
    ['opening', 'expired'],
    ['paid', 'complete'],
  ])('is refused as %s when the page is %s by the time it holds the money', async (why, status) => {
    const w = world();
    w.retrieve.mockResolvedValue({ id: 'cs_mine', status });
    expect(await refusalOf(reserveOpenCardPage(w.deps, lines, 'cs_mine'))).toBe(why);
  });
});
