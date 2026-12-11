import { describe, expect, it } from 'vitest';
import {
  MAX_ENTRIES_PER_PAYMENT_LINK,
  STRIPE_METADATA_VALUE_MAX,
  packEntryIdsMetadata,
} from './entryIdsMetadata';

const uuid = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const ids = (n: number) => Array.from({ length: n }, (_, i) => uuid(i + 1));

/** Joins the parts back in order, the way a person reading Stripe would. */
function readBack(m: Record<string, string>): string[] {
  if (m.entry_ids !== undefined) return JSON.parse(m.entry_ids) as string[];
  const count = Number(m.entry_ids_parts);
  return Array.from(
    { length: count },
    (_, i) => JSON.parse(m[`entry_ids_${i + 1}`]) as string[]
  ).flat();
}

describe('packEntryIdsMetadata (MYK9-2939)', () => {
  it('keeps the single entry_ids value unchanged while it fits (12 UUIDs)', () => {
    const m = packEntryIdsMetadata(ids(12));
    expect(Object.keys(m)).toEqual(['entry_ids']);
    expect(m.entry_ids).toBe(JSON.stringify(ids(12)));
    expect(m.entry_ids.length).toBeLessThanOrEqual(STRIPE_METADATA_VALUE_MAX);
  });

  it('splits 13 UUIDs, which overflow one value, into parts and drops entry_ids', () => {
    expect(JSON.stringify(ids(13)).length).toBeGreaterThan(STRIPE_METADATA_VALUE_MAX);
    const m = packEntryIdsMetadata(ids(13));
    expect(m.entry_ids).toBeUndefined();
    expect(m.entry_ids_parts).toBe('2');
    expect(JSON.parse(m.entry_ids_1)).toEqual(ids(12));
    expect(JSON.parse(m.entry_ids_2)).toEqual([uuid(13)]);
  });

  it('keeps every value within 500 characters and the order intact at the line-item limit', () => {
    const all = ids(MAX_ENTRIES_PER_PAYMENT_LINK);
    const m = packEntryIdsMetadata(all);
    for (const value of Object.values(m)) {
      expect(value.length).toBeLessThanOrEqual(STRIPE_METADATA_VALUE_MAX);
    }
    expect(Object.keys(m).length).toBeLessThan(40); // room under Stripe's 50 keys
    expect(readBack(m)).toEqual(all);
  });

  it('round-trips the single-value shape', () => {
    expect(readBack(packEntryIdsMetadata(['e1', 'e2']))).toEqual(['e1', 'e2']);
  });

  it('stays at 99, the number the refusal sentences spell out', () => {
    // stripe-payment-link and paymentLinkMessages write "99" out so the dialog map stays pinned.
    expect(MAX_ENTRIES_PER_PAYMENT_LINK).toBe(99);
  });

  it('refuses an id that cannot fit one value', () => {
    expect(() => packEntryIdsMetadata(['x'.repeat(STRIPE_METADATA_VALUE_MAX)])).toThrow(
      /does not fit/
    );
  });
});
