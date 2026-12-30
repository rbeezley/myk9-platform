// MYK9-3758: refuse a payment link that would collect more than the entry form still owes.
// The rule is _shared/formDueCap.ts. Pages already open for the same money are closed by
// _shared/cardPageReservation.ts, whose refusals are worded here too.
// Deno-free so it runs under vitest.

import {
  dueCentsForEntry,
  linesOverFormDue,
  loadFormDues,
  type CardLine,
  type FormDueClient,
} from '../_shared/formDueCap.ts';
import { cardPageRefusalStatus, type CardPageRefusal } from '../_shared/cardPageReservation.ts';

export const NOT_AWAITING_PAYMENT_MESSAGE =
  'One or more entries are already paid or not awaiting payment';
export const FORM_OWES_NOTHING_MESSAGE =
  'This entry form already has enough money recorded to cover these classes.';
export const FORM_OWES_LESS_MESSAGE =
  'This entry form already has money recorded and owes less than these class fees.';
export const PAYMENT_JUST_COMPLETED_MESSAGE =
  'A payment for one of these entries just completed — refresh to see it before requesting again.';
export const PAGE_OPENING_MESSAGE =
  'Another payment page is being opened for this entry form. Try again in a moment.';
export const OLDER_PAGE_NOT_CLOSED_MESSAGE =
  'Could not safely replace an existing payment link. Please try again.';
export const FORM_DUE_UNREADABLE_MESSAGE =
  'Could not check what this entry form still owes. Please try again.';

export interface FormDueRefusal {
  status: 409 | 503;
  error: string;
}

export async function refuseLinkOverFormDue(
  client: FormDueClient,
  lines: readonly CardLine[]
): Promise<FormDueRefusal | null> {
  const unreadable = (message: string): FormDueRefusal => {
    console.error('Could not read what the entry form still owes:', message);
    return { status: 503, error: FORM_DUE_UNREADABLE_MESSAGE };
  };
  const loaded = await loadFormDues(
    client,
    lines.map(line => line.entryId)
  );
  if (!loaded.ok) return unreadable(loaded.message);
  const { dues } = loaded;

  const [firstOver] = linesOverFormDue(lines, dues);
  if (firstOver) {
    const owesSome = dueCentsForEntry(firstOver, dues) > 0;
    return { status: 409, error: owesSome ? FORM_OWES_LESS_MESSAGE : FORM_OWES_NOTHING_MESSAGE };
  }
  return null;
}

/** MYK9-3780: the words for a link that openReservedCardPage would not open. */
export function cardPageRefusal(refusal: CardPageRefusal): FormDueRefusal {
  const status = cardPageRefusalStatus(refusal);
  switch (refusal) {
    case 'not_due':
      return { status, error: NOT_AWAITING_PAYMENT_MESSAGE };
    case 'paid':
      return { status, error: PAYMENT_JUST_COMPLETED_MESSAGE };
    case 'over_due':
      return { status, error: FORM_OWES_LESS_MESSAGE };
    case 'opening':
      return { status, error: PAGE_OPENING_MESSAGE };
    case 'unavailable':
      return { status, error: OLDER_PAGE_NOT_CLOSED_MESSAGE };
  }
}
