// MYK9-2939: Stripe metadata holds at most 500 characters per value and 50 keys per object.
// A payment link's entry ids, as one JSON array, overflow that at 13 UUIDs (508 characters),
// so Stripe refused the whole link. The ids now go in as many values as they need.
//
// Shape: when every id fits one value, `entry_ids` holds the JSON array exactly as before.
// When they do not, there is NO `entry_ids` key (so nothing can read a part as the whole);
// instead `entry_ids_parts` holds the count N and `entry_ids_1` … `entry_ids_N` each hold a
// JSON array, in order. Every value stays within Stripe's 500.
//
// The webhook does not read these: it reconciles from the entry_payment_links row, matched
// by Checkout Session id. They are a trace for people reading the payment in Stripe.

/** Stripe's limit on one metadata value. */
export const STRIPE_METADATA_VALUE_MAX = 500;

/** Stripe Checkout takes at most 100 line items; one is the service fee. */
export const MAX_ENTRIES_PER_PAYMENT_LINK = 99;

export type EntryIdsMetadata = Record<string, string>;

export function packEntryIdsMetadata(entryIds: readonly string[]): EntryIdsMetadata {
  const parts: string[] = [];
  let current: string[] = [];
  for (const id of entryIds) {
    const next = [...current, id];
    if (current.length > 0 && JSON.stringify(next).length > STRIPE_METADATA_VALUE_MAX) {
      parts.push(JSON.stringify(current));
      current = [id];
    } else {
      current = next;
    }
  }
  parts.push(JSON.stringify(current));

  const tooLong = parts.find(p => p.length > STRIPE_METADATA_VALUE_MAX);
  if (tooLong) {
    // Only an id over ~496 characters can do this; entry ids are UUIDs. Fail loudly.
    throw new Error(`an entry id does not fit one Stripe metadata value (${tooLong.length})`);
  }

  if (parts.length === 1) return { entry_ids: parts[0] };
  const metadata: EntryIdsMetadata = { entry_ids_parts: String(parts.length) };
  parts.forEach((part, i) => {
    metadata[`entry_ids_${i + 1}`] = part;
  });
  return metadata;
}
