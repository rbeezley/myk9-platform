/**
 * What an entry form still owes, for the person who placed it (MYK9-3760).
 *
 * The rule is the database's `private.enrollment_due_cents`: `total_amount` (what the form owes,
 * in cents) less desk money held (`paid_amount - refund_amount`, in dollars) and card money
 * (`card_covered_cents`), here never below zero. The secretary's screens read the same figures
 * through `enrollmentRemainingDollars`.
 *
 * A form's money belongs to whoever placed it (`enrollments.handler_id`). A dog owner whose dog is
 * on someone else's form may still read the row (a secretary who also shows, for one), so the check
 * is made here on both read paths: anyone else gets `form_due_cents: null`, and the raw amounts
 * never leave this function. `payer_owns_dog` goes with it, because the online cart takes only the
 * payer's own dogs.
 *
 * `owed_by_other` says whose debt the ROW is, because the read also returns entries this viewer only
 * handles. On a form someone else placed, a dog's owner still sees their class fee; a person who
 * only handles that dog owes nothing. It sits on the row, not the embed: RLS hides another person's
 * form, so for a handler the embed is null.
 *
 * @module services/database/entries/formBalanceRule
 */

const centsOf = (dollars: unknown): number => Math.round(Number(dollars ?? 0) * 100);

export function applyFormBalanceRule(row: Record<string, unknown>, viewerPersonId: string): void {
  const embed = row['registration'];
  const dog = row['dog'] as { owner_id?: unknown; co_owner_id?: unknown } | null | undefined;
  const ownsDog = dog?.owner_id === viewerPersonId || dog?.co_owner_id === viewerPersonId;
  const placedForm =
    (embed as { handler_id?: unknown } | null | undefined)?.handler_id === viewerPersonId;
  row['owed_by_other'] =
    row['registration_id'] != null &&
    row['handler_id'] === viewerPersonId &&
    !placedForm &&
    !ownsDog;

  if (!embed || typeof embed !== 'object' || Array.isArray(embed)) return;
  const {
    handler_id: _placedBy,
    total_amount: totalCents,
    paid_amount: paid,
    refund_amount: refunded,
    card_covered_cents: cardCents,
    ...registration
  } = embed as Record<string, unknown>;

  const due =
    placedForm && totalCents != null
      ? Number(totalCents) - (centsOf(paid) - centsOf(refunded)) - Number(cardCents ?? 0)
      : NaN;
  row['registration'] = {
    ...registration,
    form_due_cents: Number.isFinite(due) ? Math.max(0, due) : null,
    payer_owns_dog: placedForm && ownsDog,
  };
}
