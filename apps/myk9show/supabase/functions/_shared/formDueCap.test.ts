// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  enrollmentDueCents,
  lessOpenLinks,
  linesOverFormDue,
  loadFormDues,
  type FormDueClient,
  type FormDues,
} from './formDueCap';
import type { ShowMoneyLockClient } from './showMoneyLock';
import {
  decideCartFormDue,
  ENTRY_MISMATCH_MESSAGE,
  FORM_DUE_CHECK_FAILED_MESSAGE,
  FORM_PAID_MESSAGE,
} from '../stripe-checkout/formDueGate';
import {
  FORM_DUE_UNREADABLE_MESSAGE,
  OPEN_LINK_COVERS_FORM_MESSAGE,
  OPEN_LINK_LEAVES_LESS_MESSAGE,
  refuseLinkOverFormDue,
} from '../stripe-payment-link/formDueRefusal';
import { addMoneyRootFees, stampWithinFormDue } from '../stripe-webhook/formDuePatches';

type Row = Record<string, unknown>;

const entry = (id: string, over: Row = {}): Row => ({
  id,
  registration_id: 'form',
  moved_from_entry_id: null,
  entry_fee: 30,
  payment_status: 'pending',
  stripe_payment_intent_id: null,
  card_paid: false,
  refund_amount: null,
  deleted_at: null,
  ...over,
});
const form = (over: Row = {}): Row => ({
  id: 'form',
  total_amount: 9000,
  paid_amount: 0,
  refund_amount: null,
  card_covered_cents: 0,
  ...over,
});

interface Fake {
  entries: Row[];
  forms: Row[];
  /** This table's reads answer with an error. */
  failOn?: string;
  /** show_id of each held money lock. */
  locks?: Set<string>;
}
type FakeClient = FormDueClient & ShowMoneyLockClient;

/** Filters rows as `.in()` would; a form embeds its entries, as the one read does. */
function fake({ entries, forms, failOn, locks = new Set() }: Fake) {
  const rowsOf = (table: string): Row[] =>
    table === 'entries'
      ? entries
      : forms.map(row => ({
          ...row,
          entries: entries.filter(entryRow => entryRow.registration_id === row.id),
        }));
  const from = (table: string) => {
    const answer = (rows: Row[]) =>
      table === failOn
        ? { data: null, error: { message: 'connection reset' } }
        : { data: rows.map(row => ({ ...row })), error: null };
    return {
      select: () => ({
        in: async (column: string, values: string[]) =>
          answer(rowsOf(table).filter(row => values.includes(row[column] as string))),
      }),
      insert: (row: Row) => ({
        select: () => ({
          single: async () => {
            const showId = row.show_id as string;
            if (locks.has(showId)) return { error: { code: '23505' } };
            locks.add(showId);
            return { error: null };
          },
        }),
      }),
      update: () => ({
        eq: () => ({ lt: () => ({ select: async () => ({ data: [], error: null }) }) }),
      }),
      delete: () => ({
        eq: (_column: string, showId: string) => ({
          eq: async () => {
            locks.delete(showId);
            return { error: null };
          },
        }),
      }),
    };
  };
  return { from } as unknown as FakeClient;
}
const client = (entries: Row[], forms: Row[], failOn?: string) => fake({ entries, forms, failOn });

const three = [entry('a'), entry('b'), entry('c')];
const line = (entryId: string, cents = 3000) => ({ entryId, cents });

async function dues(entries: Row[], forms: Row[], ids = ['a', 'b', 'c']): Promise<FormDues> {
  const loaded = await loadFormDues(client(entries, forms), ids);
  if (!loaded.ok) throw new Error(loaded.message);
  return loaded.dues;
}

describe('what a form owes', () => {
  it.each([
    ['nothing received', {}, 9000],
    ['$60 by check', { paid_amount: 60 }, 3000],
    ['$60 paid, $10 handed back', { paid_amount: 60, refund_amount: '10.00' }, 4000],
    ['desk and card money', { paid_amount: 30, card_covered_cents: 3000 }, 3000],
    ['cents that do not survive binary floats', { paid_amount: '64.35' }, 2565],
    ['more held than owed', { paid_amount: 100 }, -1000],
  ])('%s', (_name, over, expected) => {
    expect(enrollmentDueCents(form(over) as never)).toBe(expected);
  });

  it('is the SQL rule private.enrollment_due_cents, as last defined', () => {
    const dir = resolve(__dirname, '../../../../../supabase/migrations');
    const bodies = readdirSync(dir)
      .sort()
      .flatMap(name => {
        const sql = readFileSync(resolve(dir, name), 'utf8');
        return [
          ...sql.matchAll(
            /CREATE (?:OR REPLACE )?FUNCTION private\.enrollment_due_cents\([\s\S]*?AS \$(\w*)\$([\s\S]*?)\$\1\$/gi
          ),
        ].map(match => match[2].replace(/\s+/g, ' ').trim());
      });
    // Changed on purpose? Change enrollmentDueCents in formDueCap.ts to match.
    expect(bodies.at(-1)).toBe(
      'SELECT COALESCE(en.total_amount, 0) - round((COALESCE(en.paid_amount, 0) - COALESCE(en.refund_amount, 0)) * 100)::integer - COALESCE(en.card_covered_cents, 0) FROM public.enrollments en WHERE en.id = p_enrollment_id;'
    );
  });
});

describe('one read of a form and its entries', () => {
  it('never straddles an order that commits card money and card_paid together', async () => {
    const reads: string[] = [];
    const db = client(three, [form()]);
    const counted = {
      from: (table: 'entries' | 'enrollments') => {
        reads.push(table);
        return db.from(table as 'entries');
      },
    } as unknown as FormDueClient;
    await loadFormDues(counted, ['a', 'b', 'c']);
    // The entries read only finds the form; every figure comes from the one enrollments read.
    expect(reads).toEqual(['entries', 'enrollments']);
  });
});

describe('fitting card lines to the balance', () => {
  it('$60 held on a $90 form takes one more $30 class, never three', async () => {
    const d = await dues(three, [form({ paid_amount: 60 })]);
    expect(linesOverFormDue([line('a'), line('b'), line('c')], d)).toEqual(['b', 'c']);
    expect(linesOverFormDue([line('b')], d)).toEqual([]);
  });

  it('refuses a class that costs more than the balance rather than part-charging it', async () => {
    const d = await dues(three, [form({ paid_amount: 70 })]);
    expect(linesOverFormDue([line('a')], d)).toEqual(['a']);
  });

  it('judges each form on its own', async () => {
    const d = await dues(
      [entry('a'), entry('x', { registration_id: 'other' })],
      [form({ total_amount: 3000, paid_amount: 30 }), form({ id: 'other', total_amount: 3000 })],
      ['a', 'x']
    );
    expect(linesOverFormDue([line('a'), line('x')], d)).toEqual(['a']);
  });

  it('leaves an entry with no form, or no stored fee, as it was', async () => {
    const d = await dues(
      [entry('a', { registration_id: null }), entry('b', { entry_fee: null })],
      [form({ total_amount: 0 })],
      ['a', 'b']
    );
    expect(linesOverFormDue([line('a'), line('b')], d)).toEqual([]);
  });

  it('reads the fee and form of a moved entry from its money root', async () => {
    const d = await dues(
      [entry('root'), entry('dest', { entry_fee: 0, moved_from_entry_id: 'root' })],
      [form({ total_amount: 3000, paid_amount: 30 })],
      ['dest']
    );
    expect(linesOverFormDue([line('dest')], d)).toEqual(['dest']);
  });

  it('counts a class stamped paid whose order is not written yet, once', async () => {
    const stamped = { payment_status: 'paid', stripe_payment_intent_id: 'pi_1' };
    const before = await dues(
      [entry('a', stamped), entry('b'), entry('c')],
      [form({ paid_amount: 30 })]
    );
    expect(before.dueCentsByFormId.get('form')).toBe(3000);
    const after = await dues(
      [entry('a', { ...stamped, card_paid: true }), entry('b'), entry('c')],
      [form({ paid_amount: 30, card_covered_cents: 3000 })]
    );
    expect(after.dueCentsByFormId.get('form')).toBe(3000);
  });

  it('answers a failed or missing read as a failure, never as nothing held', async () => {
    expect((await loadFormDues(client(three, [form()], 'entries'), ['a'])).ok).toBe(false);
    expect((await loadFormDues(client(three, [form()], 'enrollments'), ['a'])).ok).toBe(false);
    expect((await loadFormDues(client(three, []), ['a'])).ok).toBe(false);
  });
});

describe('payment links', () => {
  const openLink = (...ids: string[]) => ({ entry_ids: ids });
  it('do not count an open link for a class the desk has since settled', async () => {
    const d = await dues(
      [entry('a', { payment_status: 'paid' }), entry('b')],
      [form({ total_amount: 6000, paid_amount: 30 })],
      ['b']
    );
    expect(lessOpenLinks(d, ['a']).dueCentsByFormId.get('form')).toBe(3000);
  });

  const refuse = (
    { links = [], ...over }: Partial<Fake> & { links?: { entry_ids: string[] }[] },
    ...lines: ReturnType<typeof line>[]
  ) =>
    refuseLinkOverFormDue(fake({ entries: three, forms: [form()], ...over }), lines, async () => ({
      data: links,
      error: null,
    }));

  it('refuses a second link once the first covers the balance', async () => {
    const forms = [form({ paid_amount: 60 })];
    expect(await refuse({ forms, links: [openLink('a')] }, line('b'))).toEqual({
      status: 409,
      error: OPEN_LINK_COVERS_FORM_MESSAGE,
    });
    expect(await refuse({ forms }, line('b'))).toBeNull();
  });

  it('says when the open link leaves some of the balance: $50 owed, $30 open, $30 class', async () => {
    expect(
      await refuse({ forms: [form({ paid_amount: 40 })], links: [openLink('a')] }, line('b'))
    ).toEqual({ status: 409, error: OPEN_LINK_LEAVES_LESS_MESSAGE });
  });

  it('still makes one link per class on a form that holds nothing', async () => {
    expect(await refuse({ links: [openLink('a', 'b')] }, line('c'))).toBeNull();
  });

  it('makes no link when the balance or the open links cannot be read', async () => {
    const refusal = { status: 503, error: FORM_DUE_UNREADABLE_MESSAGE };
    expect(await refuse({ failOn: 'enrollments' }, line('a'))).toEqual(refusal);
    const unread = async () => ({ data: null, error: { message: 'timeout' } });
    expect(await refuseLinkOverFormDue(client(three, [form()]), [line('a')], unread)).toEqual(
      refusal
    );
  });
});

describe('Finish Payment carts', () => {
  const items = ['a', 'b', 'c'].map(id => ({
    id: `item-${id}`,
    dog_id: 'dog',
    class_id: `class-${id}`,
    entry_id: id as string | null,
  }));
  const storedEntries = new Map(
    items.map(item => [item.entry_id as string, { dog_id: 'dog', class_id: item.class_id }])
  );
  const decide = (over: Partial<Fake>, cart = items) =>
    decideCartFormDue(fake({ entries: three, forms: [form()], ...over }), {
      items: cart,
      centsByItemId: new Map(cart.map(item => [item.id, 3000])),
      storedEntries,
    });
  const held = (paid_amount: number) => ({ forms: [form({ paid_amount })] });
  const refusal = (status: number, error: string) => ({ kind: 'refuse', status, body: { error } });

  it('refuses $90 on a form that owes $30, naming the $30', async () => {
    const decision = await decide(held(60));
    expect(decision).toMatchObject({ kind: 'refuse', status: 409 });
    expect(decision.kind === 'refuse' && decision.body.error).toContain('still owes $30.00');
  });

  it('takes the one class that settles it', async () => {
    expect(await decide(held(60), items.slice(0, 1))).toEqual({ kind: 'allow' });
  });

  it('says so when the form is already covered', async () => {
    expect(await decide(held(90))).toEqual(refusal(409, FORM_PAID_MESSAGE));
  });

  it('never caps a new class', async () => {
    const fresh = [{ ...items[0], entry_id: null }];
    expect(await decide(held(90), fresh)).toEqual({ kind: 'allow' });
  });

  it("never tells one exhibitor what another dog's entry form owes", async () => {
    const reads = held(60);
    const theirs = [{ ...items[0], dog_id: 'my-dog' }];
    const wrongClass = [{ ...items[0], class_id: 'class-b' }];
    const unknown = [{ ...items[0], entry_id: 'no-such-entry' }];
    for (const cart of [theirs, wrongClass, unknown]) {
      // The form read fails here, so a 409 proves the form was never asked.
      expect(await decide({ ...reads, failOn: 'enrollments' }, cart)).toEqual(
        refusal(409, ENTRY_MISMATCH_MESSAGE)
      );
    }
  });

  it('charges nothing when the form cannot be read', async () => {
    expect(await decide({ failOn: 'enrollments' })).toMatchObject(
      refusal(503, FORM_DUE_CHECK_FAILED_MESSAGE)
    );
  });
});

describe('a card payment that lands on a part-paid form', () => {
  const noWait = async () => {};
  const request = (...ids: string[]) => ({
    showId: 'show',
    patches: ids.map(id => ({ id })),
    chargedCentsById: new Map(ids.map(id => [id, 3000])),
  });
  /** Stamps the rows in the fake database, as the guarded update does. */
  const stampInto =
    (entries: Row[], intent: string) =>
    async (split: { patches: { id: string }[]; overDueEntryIds: string[] }) => {
      for (const { id } of split.patches) {
        await Promise.resolve();
        const row = entries.find(r => r.id === id && r.payment_status === 'pending');
        if (row) Object.assign(row, { payment_status: 'paid', stripe_payment_intent_id: intent });
      }
      return split;
    };

  it('stamps only what the form still owes, and gives the lock back', async () => {
    const locks = new Set<string>();
    const db = fake({ entries: three, forms: [form({ paid_amount: 60 })], locks });
    let heldWhileStamping = false;
    const result = await stampWithinFormDue(db, request('a', 'b', 'c'), async split => {
      heldWhileStamping = locks.has('show');
      return split;
    });
    expect(result).toMatchObject({ patches: [{ id: 'a' }], overDueEntryIds: ['b', 'c'] });
    expect(heldWhileStamping).toBe(true);
    expect(locks.size).toBe(0);
  });

  it('two payments for different classes never both take the last $30', async () => {
    const entries = three.map(row => ({ ...row }));
    const db = fake({ entries, forms: [form({ paid_amount: 60 })] });
    const results = await Promise.all([
      stampWithinFormDue(db, request('a'), stampInto(entries, 'pi_1'), noWait),
      stampWithinFormDue(db, request('b'), stampInto(entries, 'pi_2'), noWait),
    ]);
    expect(entries.filter(row => row.payment_status === 'paid')).toHaveLength(1);
    expect(results.flatMap(result => result.overDueEntryIds)).toHaveLength(1);
  });

  it('a second delivery of one payment never queues a refund for what the first stamped', async () => {
    const entries = three.map(row => ({ ...row }));
    const db = fake({ entries, forms: [form({ paid_amount: 60 })] });
    await stampWithinFormDue(db, request('a'), stampInto(entries, 'pi_1'), noWait);
    const again = await stampWithinFormDue(db, request('a'), async split => split, noWait);
    expect(again).toMatchObject({ patches: [{ id: 'a' }], overDueEntryIds: [] });
  });

  it('takes no lock when the form owes for every unpaid class', async () => {
    const db = fake({ entries: three, forms: [form()], locks: new Set(['show']) });
    const result = await stampWithinFormDue(db, request('a', 'b'), async split => split, noWait);
    expect(result.overDueEntryIds).toEqual([]);
  });

  it('writes nothing and throws while another payment task keeps the lock', async () => {
    const db = fake({
      entries: three,
      forms: [form({ paid_amount: 60 })],
      locks: new Set(['show']),
    });
    let stamped = false;
    await expect(
      stampWithinFormDue(db, request('a'), async () => (stamped = true), noWait)
    ).rejects.toThrow('Could not take the money lock');
    expect(stamped).toBe(false);
  });

  it('gives the lock back when a stamp throws', async () => {
    const locks = new Set<string>();
    const db = fake({ entries: three, forms: [form({ paid_amount: 60 })], locks });
    await expect(
      stampWithinFormDue(db, request('a'), async () => {
        throw new Error('update unconfirmed');
      })
    ).rejects.toThrow('update unconfirmed');
    expect(locks.size).toBe(0);
  });

  it('judges a class Stripe reported no line for at its stored fee', async () => {
    const db = client(three, [form({ paid_amount: 90 })]);
    const result = await stampWithinFormDue(
      db,
      { ...request('a', 'b', 'c'), chargedCentsById: new Map() },
      async split => split
    );
    expect(result.overDueEntryIds).toEqual(['a', 'b', 'c']);
  });

  it('throws on a failed read, so Stripe redelivers before anything is written', async () => {
    const db = client(three, [form()], 'enrollments');
    await expect(stampWithinFormDue(db, request('a'), async split => split)).rejects.toThrow(
      'Could not read what the entry form owes'
    );
  });

  it('keeps the charged fee of a moved entry under its money root', () => {
    const fees = new Map([['dest', 3000]]);
    addMoneyRootFees(fees, ['dest'], ['root']);
    expect(fees.get('root')).toBe(3000);
  });
});
