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
import { decideCartFormDue, FORM_PAID_MESSAGE } from '../stripe-checkout/formDueGate';
import {
  FORM_DUE_UNREADABLE_MESSAGE,
  OPEN_LINK_COVERS_FORM_MESSAGE,
  refuseLinkOverFormDue,
} from '../stripe-payment-link/formDueRefusal';
import { addMoneyRootFees, splitPatchesByFormDue } from '../stripe-webhook/formDuePatches';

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

/** Filters rows as `.in()` would; `failOn` answers that table with an error. */
function client(entries: Row[], forms: Row[], failOn?: string): FormDueClient {
  return {
    from: table => ({
      select: () => ({
        in: async (column, values) =>
          table === failOn
            ? { data: null, error: { message: 'connection reset' } }
            : {
                data: (table === 'entries' ? entries : forms).filter(row =>
                  values.includes(row[column] as string)
                ),
                error: null,
              },
      }),
    }),
  };
}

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
  const openLinks =
    (...ids: string[]) =>
    async () => ({ data: [{ entry_ids: ids }], error: null });

  it('refuses a second link once the first covers the balance', async () => {
    const held = client(three, [form({ paid_amount: 60 })]);
    expect(await refuseLinkOverFormDue(held, [line('b')], openLinks('a'))).toEqual({
      status: 409,
      error: OPEN_LINK_COVERS_FORM_MESSAGE,
    });
    expect(await refuseLinkOverFormDue(held, [line('b')], openLinks())).toBeNull();
  });

  it('still makes one link per class on a form that holds nothing', async () => {
    const empty = client(three, [form()]);
    expect(await refuseLinkOverFormDue(empty, [line('c')], openLinks('a', 'b'))).toBeNull();
  });

  it('does not count an open link for a class the desk has since settled', async () => {
    const d = await dues(
      [entry('a', { payment_status: 'paid' }), entry('b')],
      [form({ total_amount: 6000, paid_amount: 30 })],
      ['b']
    );
    expect(lessOpenLinks(d, ['a']).dueCentsByFormId.get('form')).toBe(3000);
  });

  it('makes no link when the balance or the open links cannot be read', async () => {
    const refusal = { status: 503, error: FORM_DUE_UNREADABLE_MESSAGE };
    const failing = client(three, [form()], 'enrollments');
    expect(await refuseLinkOverFormDue(failing, [line('a')], openLinks())).toEqual(refusal);
    const unread = async () => ({ data: null, error: { message: 'timeout' } });
    expect(await refuseLinkOverFormDue(client(three, [form()]), [line('a')], unread)).toEqual(
      refusal
    );
  });
});

describe('Finish Payment carts', () => {
  const items = ['a', 'b', 'c'].map(id => ({ id: `item-${id}`, entry_id: id }));
  const cents = new Map(items.map(item => [item.id, 3000]));
  const held = (paid_amount: number) => client(three, [form({ paid_amount })]);

  it('refuses $90 on a form that owes $30, naming the $30', async () => {
    const decision = await decideCartFormDue(held(60), items, cents);
    expect(decision).toMatchObject({ kind: 'refuse', status: 409 });
    expect(decision.kind === 'refuse' && decision.body.error).toContain('still owes $30.00');
  });

  it('takes the one class that settles it', async () => {
    expect(await decideCartFormDue(held(60), items.slice(0, 1), cents)).toEqual({ kind: 'allow' });
  });

  it('says so when the form is already covered', async () => {
    expect(await decideCartFormDue(held(90), items, cents)).toMatchObject({
      status: 409,
      body: { error: FORM_PAID_MESSAGE },
    });
  });

  it('never caps a new class', async () => {
    const fresh = [{ id: 'item-new', entry_id: null }];
    expect(await decideCartFormDue(held(90), fresh, new Map([['item-new', 3000]]))).toEqual({
      kind: 'allow',
    });
  });
});

describe('a link paid after the desk recorded money', () => {
  const patches = three.map(row => ({ id: row.id as string }));
  const charged = new Map(patches.map(patch => [patch.id, 3000]));

  it('stamps only what the form still owes', async () => {
    expect(
      await splitPatchesByFormDue(client(three, [form({ paid_amount: 60 })]), patches, charged)
    ).toEqual({ patches: [{ id: 'a' }], overDueEntryIds: ['b', 'c'] });
  });

  it('judges a class Stripe reported no line for at its stored fee', async () => {
    const result = await splitPatchesByFormDue(
      client(three, [form({ paid_amount: 90 })]),
      patches,
      new Map()
    );
    expect(result.overDueEntryIds).toEqual(['a', 'b', 'c']);
  });

  it('throws on a failed read, so Stripe redelivers before anything is written', async () => {
    await expect(
      splitPatchesByFormDue(client(three, [form()], 'enrollments'), patches, charged)
    ).rejects.toThrow('Could not read what the entry form owes');
  });

  it('keeps the charged fee of a moved entry under its money root', () => {
    const fees = new Map([['dest', 3000]]);
    addMoneyRootFees(fees, ['dest'], ['root']);
    expect(fees.get('root')).toBe(3000);
  });
});
