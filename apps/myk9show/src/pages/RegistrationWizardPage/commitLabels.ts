import { formatCartCurrency } from '@/store/cartStore.helpers';
import type { PaymentMethod } from '@/types/show-registration-types';

/**
 * Honest, method-aware label for the Payment-step commit button
 * (UX walk remediation 4.A).
 *
 * The entry is written the moment this button is pressed, so the label must SAY
 * so — never a bare "Next", which hid the commit and made the following screen
 * feel like it auto-submitted. For cash/check it also names the real obligation
 * ("pay cash at show" / "bring check to show") so an exhibitor knows they are
 * DONE here, not that money is owed online right now — the same confusion the "Finish
 * Payment" nag caused on cash entries (4.C).
 *
 * MYK9-1964: a card press opens Stripe directly, so with the amount due known
 * the label names it ("Pay $32.10"), the same figure the step's total shows.
 * `amountDueCents` is that total; null or zero (not yet known, nothing to pay)
 * keeps the plain card label.
 *
 * MYK9-2673: when every selected class is a waitlist request nothing is
 * charged, whatever method is preselected, so the label says what happens.
 *
 * MYK9-2931: in the staff wizard a card press only SAVES the unpaid entry; the card is typed on
 * Stripe's page from the receipt after. The label says so, so filing is not mistaken for payment.
 */
export function getPaymentSubmitLabel(
  paymentMethod: PaymentMethod | undefined,
  amountDueCents: number | null = null,
  waitlistOnly = false,
  staffWorkflow = false,
  drawEntry = false
): string {
  if (drawEntry) return 'Enter the draw';
  if (waitlistOnly) return 'Join waitlist';
  switch (paymentMethod) {
    case 'credit_card':
      if (staffWorkflow) return 'Save entry, then take card';
      return amountDueCents !== null && amountDueCents > 0
        ? `Pay ${formatCartCurrency(amountDueCents)}`
        : 'Submit & pay';
    case 'cash':
      return 'Submit, pay cash at show';
    case 'check':
      return 'Submit, bring check to show';
    // secretary_paid / group_payment / waived are staff-recorded or no-charge:
    // the money side is already handled, so the button is a plain honest commit.
    case 'secretary_paid':
    case 'group_payment':
    case 'waived':
    case 'form_money':
      return 'Submit entry';
    default:
      return 'Submit entry';
  }
}
