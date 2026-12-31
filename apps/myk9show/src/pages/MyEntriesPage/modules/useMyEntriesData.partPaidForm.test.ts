import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useMyEntriesData } from './useMyEntriesData';
import { buildFinishPaymentHref } from '@/features/payments/finishPaymentHref';
import { dogLineClassWord } from './dogLineWords';
import { groupEntriesByShow } from './groupEntriesByShow';
import { deriveDogChip } from './myShowDogState';
import { settledOrderFacts } from './settledMoneyWord';
import { deriveShowMoneyState } from './showMoneyState';
import { describeOrderReceiptMoney } from './orderReceiptMoney';
import { getOrderPayAtShowPrompt } from './myEntryOrderBalance';
import { hideOffersShownOnWaitlistCards } from './ownEntryVisibility';
import { getUserEntries } from '@/services/database/entries';
import { applyFormBalanceRule } from '@/services/database/entries/formBalanceRule';
import { useAuthContext } from '@/hooks/useAuthContext';

vi.mock('@/services/database/entries', () => ({ getUserEntries: vi.fn() }));
vi.mock('@/hooks/useAuthContext');
vi.mock('@/services/AuditService', () => ({ auditService: { log: vi.fn() } }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  LoggingService: { getInstance: () => ({ error: vi.fn(), log: vi.fn(), info: vi.fn() }) },
}));

/**
 * MYK9-3760: a part payment is recorded on the form and leaves every class `pending`, so My Shows
 * and My Payments added up three $30 classes and told an exhibitor who had paid $60 that $90 was due.
 * The rows go through the same rule the read applies, from the form's own columns.
 */
const PART_PAID = {
  id: 'form-1',
  confirmation_number: 'MK9-1',
  payment_status: 'pending',
  handler_id: 'person-1',
  total_amount: 9000,
  paid_amount: 60,
  refund_amount: null,
  card_covered_cents: 0,
};

function row(id: string, overrides: Record<string, unknown> = {}, form: object | null = PART_PAID) {
  const built: Record<string, unknown> = {
    id,
    show_id: 'show-1',
    dog_id: 'dog-1',
    entry_status: 'confirmed',
    payment_status: 'pending',
    payment_method: 'online',
    entry_fee: 30,
    deleted_at: null,
    registration_id: 'form-1',
    registration: form && { ...form },
    dog: { id: 'dog-1', name: 'Juni', call_name: 'Juni', owner_id: 'person-1' },
    show: { id: 'show-1', name: 'Show', start_date: '2099-11-14', end_date: '2099-11-15' },
    class: { id: `class-${id}`, name: 'Interior Advanced', class_number: '1' },
    ...overrides,
  };
  applyFormBalanceRule(built, 'person-1');
  return built;
}

async function load(rows: Record<string, unknown>[]) {
  vi.mocked(getUserEntries).mockResolvedValue({ source: 'confirmed', data: rows, error: null });
  const { result } = renderHook(() =>
    useMyEntriesData({ persistCheckInStatus: vi.fn().mockResolvedValue(undefined) })
  );
  await waitFor(() => expect(result.current.entries.length).toBeGreaterThan(0));
  const { entries, balanceSummary } = result.current;
  return {
    entries,
    balanceSummary,
    show: deriveShowMoneyState(entries, new Date(), 'confirmed'),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(useAuthContext).mockReturnValue({
    user: { id: 'user-1' },
    personId: 'person-1',
    personIdentityState: 'resolved',
  } as unknown as ReturnType<typeof useAuthContext>);
});

describe('My Shows on a part-paid form (MYK9-3760)', () => {
  it('says $30 is due after $60 of $90, on the page, the show and the receipt', async () => {
    const { entries, balanceSummary, show } = await load([row('a'), row('b'), row('c')]);

    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(balanceSummary.onlineShowBalances[0].onlineDueCents).toBe(3000);
    expect(show).toMatchObject({ kind: 'balance-due', amountCents: 3000 });
    expect(describeOrderReceiptMoney(entries[0])).toBe('$30.00 due');
    // The cart charges whole fees, so the link names one $30 class, not three.
    const href = buildFinishPaymentHref('show-1', ['a']);
    expect(show.paymentHref).toBe(href);
    expect(balanceSummary.onlineShowBalances[0].paymentHref).toBe(href);
  });

  it('asks for $30, not $90, at the show when the classes are paid by check', async () => {
    const check = { payment_method: 'check' };
    const { entries, balanceSummary } = await load([
      row('a', check),
      row('b', check),
      row('c', check),
    ]);

    expect(balanceSummary.payAtShowDueCents).toBe(3000);
    expect(getOrderPayAtShowPrompt(entries[0])).toMatchObject({
      text: expect.stringContaining('$30'),
    });
  });

  it('says $40 is due once $10 of the $60 is returned', async () => {
    const form = { ...PART_PAID, refund_amount: 10 };
    const { balanceSummary, show } = await load(['a', 'b', 'c'].map(id => row(id, {}, form)));

    expect(balanceSummary.amountDueCents).toBe(4000);
    expect(show.amountCents).toBe(4000);
    // No set of $30 classes is $40: no cart link, the exhibitor pays the secretary.
    expect(show.paymentHref).toBeNull();
    expect(balanceSummary.onlineShowBalances[0].paymentHref).toBeNull();
  });

  it('counts the money once when an earlier desk-paid class is on the same form', async () => {
    const form = { ...PART_PAID, total_amount: 6000, paid_amount: 30 };
    const { balanceSummary, show } = await load([
      row('paid', { payment_status: 'paid' }, form),
      row('added', {}, form),
    ]);

    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(show.amountCents).toBe(3000);
    expect(show.paymentHref).toBe(buildFinishPaymentHref('show-1', ['added']));
  });

  it('takes desk money off the fees payable at the show before the online ones', async () => {
    const { balanceSummary } = await load([
      row('online'),
      row('check-1', { payment_method: 'check' }),
      row('check-2', { payment_method: 'check' }),
    ]);

    expect(balanceSummary.payAtShowDueCents).toBe(0);
    expect(balanceSummary.onlineDueCents).toBe(3000);
  });

  it('links the classes that add up to the balance, whatever their order', async () => {
    const form = { ...PART_PAID, total_amount: 8500, paid_amount: 55 };
    const { show } = await load([
      row('a', { entry_fee: 25 }, form),
      row('b', {}, form),
      row('c', {}, form),
    ]);

    expect(show.amountCents).toBe(3000);
    expect(show.paymentHref).toBe(buildFinishPaymentHref('show-1', ['b']));
  });

  it.each([
    ['checked in', { entry_status: 'checked-in' }],
    ['completed', { entry_status: 'completed' }],
    ['asked to move up', { entry_status: 'move-up-requested' }],
    ['without its own payment status', { payment_status: null }],
    ['a dog someone else owns', { dog: { id: 'dog-2', name: 'Rex', owner_id: 'person-2' } }],
  ])('links a class the cart takes, not one that is %s', async (_label, overrides) => {
    const { balanceSummary, show } = await load([
      row('a', overrides),
      row('b', overrides),
      row('c'),
    ]);

    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(show.paymentHref).toBe(buildFinishPaymentHref('show-1', ['c']));

    const none = await load([row('a', overrides), row('b', overrides), row('c', overrides)]);
    expect(none.show).toMatchObject({ amountCents: 3000, paymentHref: null });
  });

  describe('with an open mail-in wait-list offer on the form', () => {
    const offer = { entry_status: 'pending-payment' };
    const rows = (ids: string[], fee: number, form: object) =>
      ids.map(id => row(id, id === 'offer' ? offer : { entry_fee: fee }, form));
    /** What My Shows says once the wait-list card stands in for the offer. */
    const besideCard = (entries: Parameters<typeof deriveShowMoneyState>[0]) =>
      deriveShowMoneyState(
        hideOffersShownOnWaitlistCards(entries, [{ promotedEntryId: 'offer' }]),
        new Date(),
        'confirmed'
      );

    it.each([[['offer', 'b']], [['b', 'offer']]])(
      'leaves the offer owing its own fee once the class is paid (%s)',
      async ids => {
        const form = { ...PART_PAID, total_amount: 7000, paid_amount: 40 };
        const { entries, balanceSummary, show } = await load(rows(ids, 40, form));

        expect(balanceSummary.amountDueCents).toBe(3000);
        // Paid to the club, never through the cart.
        expect(show).toMatchObject({ amountCents: 3000, paymentHref: null });
        expect(balanceSummary.onlineShowBalances[0].paymentHref).toBeNull();
        // The $40 class is covered; the $30 is the offer's, on its wait-list card.
        expect(besideCard(entries)).toMatchObject({ kind: 'settled', amountCents: 0 });
      }
    );

    it.each([[['offer', 'b']], [['b', 'offer']]])(
      'keeps the rest of the class on the class, not the hidden offer (%s)',
      async ids => {
        const form = { ...PART_PAID, total_amount: 7000, paid_amount: 10 };
        const { entries, balanceSummary } = await load(rows(ids, 40, form));

        expect(balanceSummary.amountDueCents).toBe(6000);
        expect(besideCard(entries)).toMatchObject({
          kind: 'balance-due',
          amountCents: 3000,
          paymentHref: null,
        });
      }
    );

    it('links no cart for two offers, or for a class left beside an offer', async () => {
      const form = { ...PART_PAID, total_amount: 10000, paid_amount: 40 };
      const second = row('offer-2', offer, form);
      const offers = await load([...rows(['offer', 'b'], 40, form), second]);
      expect(offers.balanceSummary.amountDueCents).toBe(6000);
      expect(offers.balanceSummary.onlineShowBalances[0].paymentHref).toBeNull();

      const paidOne = { ...PART_PAID, total_amount: 11000, paid_amount: 40 };
      const beside = await load(rows(['a', 'b', 'offer'], 40, paidOne));
      expect(beside.balanceSummary.amountDueCents).toBe(7000);
      expect(beside.balanceSummary.onlineShowBalances[0].paymentHref).toBeNull();
      // The class's own card still takes its $40 online; the offer is on its wait-list card.
      expect(besideCard(beside.entries)).toMatchObject({
        amountCents: 4000,
        paymentHref: buildFinishPaymentHref('show-1', ['a']),
      });
    });

    it.each([
      ['a paid class', { payment_status: 'paid' }, { total_amount: 7000, paid_amount: 40 }, 3000],
      ['an unpaid class', {}, { total_amount: 7000, paid_amount: 0 }, 7000],
      ['a form someone else placed', {}, { handler_id: 'someone-else' }, 7000],
    ])('links no cart for a whole offer beside %s', async (_label, cls, amounts, expected) => {
      const form = { ...PART_PAID, ...amounts };
      const { entries, balanceSummary, show } = await load([
        row('b', { entry_fee: 40, ...cls }, form),
        row('offer', offer, form),
      ]);

      expect(balanceSummary.amountDueCents).toBe(expected);
      expect(balanceSummary.onlineShowBalances[0].paymentHref).toBeNull();
      expect(show).toMatchObject({ amountCents: expected, paymentHref: null });
      // An unpaid class keeps its own link where the offer is on its wait-list card.
      expect(besideCard(entries).paymentHref).toBe(
        expected === 7000 ? buildFinishPaymentHref('show-1', ['b']) : null
      );
    });

    it('counts only what is left of the offer when the money reaches it', async () => {
      const form = { ...PART_PAID, total_amount: 7000, paid_amount: 50 };
      const { balanceSummary, show } = await load(rows(['offer', 'b'], 40, form));

      expect(balanceSummary.amountDueCents).toBe(2000);
      expect(show).toMatchObject({ amountCents: 2000, paymentHref: null });
    });
  });

  it('has nothing to pay when the form holds enough', async () => {
    const form = { ...PART_PAID, paid_amount: 90 };
    const { balanceSummary, show } = await load(['a', 'b'].map(id => row(id, {}, form)));

    expect(balanceSummary.amountDueCents).toBe(0);
    expect(balanceSummary.onlineShowBalances).toEqual([]);
    expect(show).toMatchObject({ kind: 'settled', paymentHref: null });
  });

  it('follows a move-up to the fee it left behind', async () => {
    const { balanceSummary, show } = await load([
      row('a'),
      row('b'),
      row('source', { entry_status: 'moved' }),
      row('moved-up', { entry_fee: 0, moved_from_entry_id: 'source' }),
    ]);

    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(show.amountCents).toBe(3000);
    const alone = await load([
      row('source', { entry_status: 'moved' }),
      row('moved-up', { entry_fee: 0, moved_from_entry_id: 'source' }),
      row('b', { entry_fee: 40 }),
    ]);
    expect(alone.show.paymentHref).toBe(buildFinishPaymentHref('show-1', ['source']));
  });

  it('never shows a form balance to a dog owner who did not place the form', async () => {
    const form = { ...PART_PAID, handler_id: 'someone-else' };
    const { balanceSummary, show } = await load([row('a', {}, form)]);

    // Their own class fee, as before; nothing about what the form holds.
    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(show.amountCents).toBe(3000);
    const three = await load(['a', 'b', 'c'].map(id => row(id, {}, form)));
    expect(three.balanceSummary.amountDueCents).toBe(9000);
  });
});

describe('a dog the viewer only handles, on someone else’s form (MYK9-3865)', () => {
  const THEIRS = { id: 'form-2', confirmation_number: 'MK9-2', payment_status: 'pending' };
  /** `enrollments` is hidden from anyone but its placer and staff, and so is the dog. */
  const handled = (
    id: string,
    overrides: Record<string, unknown> = {},
    form: object | null = null
  ) =>
    row(
      id,
      {
        registration_id: 'form-2',
        handler_id: 'person-1',
        dog_id: 'dog-2',
        dog: null,
        ...overrides,
      },
      form
    );
  const own = () => ['a', 'b', 'c'].map(id => row(id, { handler_id: 'person-1' }));

  it.each([
    ['hidden from them', null, null],
    [
      'readable, because they are also staff',
      { ...THEIRS, handler_id: 'person-2', total_amount: 3000 },
      { id: 'dog-2', name: 'Cooper', owner_id: 'person-2' },
    ],
  ])('adds nothing to their own balance or link when the form is %s', async (_label, form, dog) => {
    const { balanceSummary, show } = await load([handled('cooper', { dog }, form), ...own()]);
    const alone = await load(own());

    expect(balanceSummary).toEqual(alone.balanceSummary);
    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(balanceSummary.onlineShowBalances[0].displayEntryIds).toEqual(['a', 'b', 'c']);
    const href = buildFinishPaymentHref('show-1', ['a']);
    expect(balanceSummary.onlineShowBalances[0].paymentHref).toBe(href);
    expect(show).toMatchObject({ amountCents: 3000, dueDogNames: ['Juni'], paymentHref: href });
  });

  it.each([
    ['online', {}],
    ['by check', { payment_method: 'check' }],
    ['as an open wait-list offer', { entry_status: 'pending-payment' }],
  ])('asks nothing of them when it is all they have, payable %s', async (_label, overrides) => {
    const { entries, balanceSummary, show } = await load([handled('cooper', overrides)]);

    expect(balanceSummary).toMatchObject({
      kind: 'known',
      amountDueCents: 0,
      currentFeesCents: 0,
      payAtShowDueCents: 0,
      onlineShowBalances: [],
    });
    expect(show).toMatchObject({ kind: 'settled', amountCents: 0, paymentHref: null });
    expect(describeOrderReceiptMoney(entries[0])).toBe('Nothing due now');
  });

  it('says "Payment needed" for an offer only to the person who has to pay it', async () => {
    const offer = { entry_status: 'pending-payment' };
    const words = async (built: Record<string, unknown>) => {
      const { entries } = await load([built]);
      const dog = groupEntriesByShow(entries)[0].dogs[0];
      const ctx = { isPastShow: false, isShowCancelled: false };
      return [
        ...settledOrderFacts(entries),
        deriveDogChip(dog, ctx).label,
        dogLineClassWord(dog.classes[0]),
      ];
    };

    expect(await words(handled('cooper', offer))).toEqual([
      'Nothing due now',
      'Waitlist',
      'waitlisted',
    ]);
    expect(await words(row('mine', offer))).toEqual([
      'Payment needed',
      'Payment needed',
      'payment needed',
    ]);
  });

  it('follows a move-up of that dog', async () => {
    const { balanceSummary, show } = await load([
      handled('source', { entry_status: 'moved' }),
      handled('moved-up', { entry_fee: 0, moved_from_entry_id: 'source' }),
    ]);
    expect(balanceSummary.amountDueCents).toBe(0);
    expect(show).toMatchObject({ kind: 'settled', amountCents: 0 });
  });

  it.each([
    ['they own the dog', { dog: { id: 'dog-2', name: 'Rex', owner_id: 'person-1' } }],
    ['they co-own the dog', { dog: { id: 'dog-2', name: 'Rex', co_owner_id: 'person-1' } }],
    ['the entry is on no form', { registration_id: null }],
  ])('still shows the class fee when %s', async (_label, overrides) => {
    const { balanceSummary, show } = await load([handled('rex', overrides)]);
    expect(balanceSummary.amountDueCents).toBe(3000);
    expect(show.amountCents).toBe(3000);
  });

  it('still asks the person who placed the form for a dog they do not own', async () => {
    const form = { ...PART_PAID, paid_amount: 0, total_amount: 3000 };
    const { balanceSummary } = await load([row('a', { handler_id: 'person-1', dog: null }, form)]);
    expect(balanceSummary.amountDueCents).toBe(3000);
  });
});

describe('answers that must not change (MYK9-3760)', () => {
  it.each([
    ['nothing received', { ...PART_PAID, paid_amount: 0 }, {}, 9000],
    ['refunded classes', { ...PART_PAID, total_amount: 0 }, { payment_status: 'refunded' }, 0],
    ['waived classes', { ...PART_PAID, total_amount: 0 }, { payment_status: 'waived' }, 0],
    [
      'marked paid online',
      { ...PART_PAID, payment_status: 'paid_online', paid_amount: 0 },
      { payment_status: 'paid' },
      0,
    ],
    ['no form', null, {}, 9000],
  ])('%s', async (_label, form, overrides, expected) => {
    const { balanceSummary, show } = await load(
      ['a', 'b', 'c'].map(id => row(id, overrides, form))
    );
    expect(balanceSummary.amountDueCents).toBe(expected);
    expect(show.amountCents).toBe(expected);
  });

  it('keeps a card-paid class out of what the rest of the form owes', async () => {
    const form = { ...PART_PAID, total_amount: 6000, paid_amount: 0, card_covered_cents: 3000 };
    const { balanceSummary } = await load([
      row('card', { payment_status: 'paid', card_paid: true }, form),
      row('added', {}, form),
    ]);
    expect(balanceSummary.amountDueCents).toBe(3000);
  });
});
