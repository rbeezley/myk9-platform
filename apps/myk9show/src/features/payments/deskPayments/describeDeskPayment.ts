import { formatFeeDollars } from '@/features/_shared/juniorFeeLimit';
import type { DevicePayment } from './deskPaymentDevice';

/** One saved payment in words: how, how much and the day it was received. */
export function describeDeskPayment(
  payment: Pick<DevicePayment, 'amount' | 'method' | 'reference' | 'receivedOn'>
) {
  const how =
    payment.method === 'check'
      ? `Check${payment.reference ? ` ${payment.reference}` : ''}`
      : 'Cash';
  const day = new Date(`${payment.receivedOn}T12:00:00`);
  const received = Number.isNaN(day.getTime())
    ? payment.receivedOn
    : day.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${how} ${formatFeeDollars(payment.amount)}, received ${received}.`;
}
