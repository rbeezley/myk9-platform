// Reads Stripe for the nightly reconciliation (MYK9-1957): every page of the four lists
// since a time, and single objects by id. Deno-free: index.ts passes the Stripe SDK client,
// which satisfies ReconcileStripeClient; the tests pass a stub. Read-only by type: the
// interface names no create, update or refund method.
import type {
  StripeChargeFact,
  StripeDisputeFact,
  StripeRefundFact,
  StripeTransferFact,
} from './reconcileTypes.ts';

/** metadata.type on a PaymentIntent the app created for entries (stripe-checkout, payment links). */
export const ENTRY_CHARGE_TYPES: ReadonlySet<string> = new Set(['entry', 'entry_payment_request']);

const PAGE_SIZE = 100;
/** 50 pages of 100 per list per night. More than that is itself worth a human look. */
export const MAX_PAGES = 50;

interface StripeObject {
  id: string;
  created: number;
  livemode: boolean;
}

export interface RawIntent extends StripeObject {
  status: string;
  amount_received: number;
  metadata?: Record<string, string> | null;
}

export interface RawRefund extends StripeObject {
  status: string | null;
  amount: number;
  payment_intent: string | RawIntent | null;
}

export interface RawTransfer extends StripeObject {
  amount: number;
  amount_reversed: number;
  transfer_group: string | null;
  destination: string | { id: string } | null;
}

export interface RawDispute extends StripeObject {
  amount: number;
  payment_intent: string | { id: string } | null;
}

export interface Page<T> {
  data: T[];
  has_more: boolean;
}

type ListParams = {
  created: { gte: number };
  limit: number;
  starting_after?: string;
  expand?: string[];
};

/** The slice of the Stripe SDK this job reads. */
export interface ReconcileStripeClient {
  paymentIntents: {
    list: (params: ListParams) => Promise<Page<RawIntent>>;
    retrieve: (id: string) => Promise<RawIntent>;
  };
  refunds: {
    list: (params: ListParams) => Promise<Page<RawRefund>>;
    retrieve: (id: string, params: { expand: string[] }) => Promise<RawRefund>;
  };
  transfers: {
    list: (params: ListParams) => Promise<Page<RawTransfer>>;
    retrieve: (id: string) => Promise<RawTransfer>;
  };
  disputes: {
    list: (params: ListParams) => Promise<Page<RawDispute>>;
  };
}

/** A Stripe response from the other mode than the key's: never compared, always a failure. */
export class StripeModeError extends Error {}

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function idOf(value: string | { id: string } | null | undefined): string | null {
  const id = typeof value === 'string' ? value : (value?.id ?? null);
  return id && id.trim() !== '' ? id : null;
}

function isEntryIntent(intent: Pick<RawIntent, 'metadata'> | null | undefined): boolean {
  return ENTRY_CHARGE_TYPES.has(intent?.metadata?.type ?? '');
}

export function toCharge(raw: RawIntent): StripeChargeFact {
  return {
    id: raw.id,
    status: raw.status,
    amountCents: raw.amount_received,
    entryCharge: isEntryIntent(raw),
    createdAt: iso(raw.created),
  };
}

export function toRefund(raw: RawRefund): StripeRefundFact {
  const intent = raw.payment_intent;
  return {
    id: raw.id,
    paymentIntentId: idOf(intent),
    entryCharge: typeof intent === 'object' && intent !== null && isEntryIntent(intent),
    status: raw.status ?? 'pending',
    amountCents: raw.amount,
    createdAt: iso(raw.created),
  };
}

export function toTransfer(raw: RawTransfer): StripeTransferFact {
  return {
    id: raw.id,
    transferGroup:
      raw.transfer_group && raw.transfer_group.trim() !== '' ? raw.transfer_group : null,
    amountCents: raw.amount,
    amountReversedCents: raw.amount_reversed ?? 0,
    destination: idOf(raw.destination),
    createdAt: iso(raw.created),
  };
}

export function toDispute(raw: RawDispute): StripeDisputeFact {
  return {
    id: raw.id,
    paymentIntentId: idOf(raw.payment_intent),
    amountCents: raw.amount,
    createdAt: iso(raw.created),
  };
}

/** Stripe says this id does not exist under the current key. */
export function isMissing(error: unknown): boolean {
  const e = error as { code?: unknown; statusCode?: unknown } | null;
  return e?.code === 'resource_missing' || e?.statusCode === 404;
}

function checkMode<T extends StripeObject>(object: T, livemode: boolean): T {
  if (object.livemode !== livemode) {
    throw new StripeModeError(
      `Stripe returned ${object.id} in ${object.livemode ? 'live' : 'test'} mode to a ${livemode ? 'live' : 'test'} key`
    );
  }
  return object;
}

/** Every page of one list, created at or after `sinceSeconds`. Throws past MAX_PAGES. */
export async function listAll<T extends StripeObject>(
  list: (params: ListParams) => Promise<Page<T>>,
  sinceSeconds: number,
  livemode: boolean,
  expand?: string[]
): Promise<T[]> {
  const all: T[] = [];
  let after: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await list({
      created: { gte: sinceSeconds },
      limit: PAGE_SIZE,
      ...(after ? { starting_after: after } : {}),
      ...(expand ? { expand } : {}),
    });
    for (const object of result.data) all.push(checkMode(object, livemode));
    const last = result.data[result.data.length - 1];
    if (!result.has_more || !last) return all;
    after = last.id;
  }
  throw new Error(`Stripe listed more than ${MAX_PAGES * PAGE_SIZE} objects in one list`);
}

/** Each id once; a missing id is reported, any other failure throws. */
export async function retrieveEach<T extends StripeObject>(
  ids: Iterable<string>,
  retrieve: (id: string) => Promise<T>,
  livemode: boolean
): Promise<{ found: T[]; missing: string[] }> {
  const found: T[] = [];
  const missing: string[] = [];
  for (const id of [...new Set(ids)].sort()) {
    try {
      found.push(checkMode(await retrieve(id), livemode));
    } catch (error) {
      if (!isMissing(error)) throw error;
      missing.push(id);
    }
  }
  return { found, missing };
}

export function createStripeReader(stripe: ReconcileStripeClient, livemode: boolean) {
  const refundExpand = ['payment_intent'];
  return {
    listCharges: async (since: number) =>
      (await listAll(p => stripe.paymentIntents.list(p), since, livemode)).map(toCharge),
    listRefunds: async (since: number) =>
      (await listAll(p => stripe.refunds.list(p), since, livemode, ['data.payment_intent'])).map(
        toRefund
      ),
    listTransfers: async (since: number) =>
      (await listAll(p => stripe.transfers.list(p), since, livemode)).map(toTransfer),
    listDisputes: async (since: number) =>
      (await listAll(p => stripe.disputes.list(p), since, livemode)).map(toDispute),
    charges: async (ids: Iterable<string>) => {
      const r = await retrieveEach(ids, id => stripe.paymentIntents.retrieve(id), livemode);
      return { found: r.found.map(toCharge), missing: r.missing };
    },
    refunds: async (ids: Iterable<string>) => {
      const r = await retrieveEach(
        ids,
        id => stripe.refunds.retrieve(id, { expand: refundExpand }),
        livemode
      );
      return { found: r.found.map(toRefund), missing: r.missing };
    },
    transfers: async (ids: Iterable<string>) => {
      const r = await retrieveEach(ids, id => stripe.transfers.retrieve(id), livemode);
      return { found: r.found.map(toTransfer), missing: r.missing };
    },
  };
}

export type StripeReader = ReturnType<typeof createStripeReader>;
