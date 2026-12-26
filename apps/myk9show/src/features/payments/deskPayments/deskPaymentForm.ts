/**
 * MYK9-2481: which saved payments belong to an entry form. A leaf module (types only), so every
 * screen and the hold match payments to forms the same way.
 */
import type { DevicePayment } from './deskPaymentDevice';

/**
 * One entry form as the desk sees it. `enrollmentId` is empty for a late entry saved on this device
 * before the server gave it a form; `entryIds` are the form's entries on this page.
 */
export interface DeskForm {
  enrollmentId: string;
  entryIds: readonly string[];
}

/**
 * Whether a saved payment belongs to this form: by its form id, or by the late entry it was saved
 * on, which keeps it on that entry's card before and after the entry gets its form.
 */
export function isPaymentForForm(
  payment: Pick<DevicePayment, 'enrollmentId' | 'entryId'>,
  form: DeskForm
): boolean {
  if (form.enrollmentId && payment.enrollmentId === form.enrollmentId) return true;
  return payment.entryId !== undefined && form.entryIds.includes(payment.entryId);
}
