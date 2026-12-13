import type { DeskPaymentRecord } from './deskPaymentStore';

/** "Dec 12" for a `YYYY-MM-DD` show-calendar date, read as that calendar day. */
function shortDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function describeDeskPayment(record: DeskPaymentRecord): string {
  const method =
    record.method === 'check'
      ? record.reference
        ? `Check #${record.reference}`
        : 'Check'
      : 'Cash';
  return `${method} $${record.amount.toFixed(2)} received ${shortDay(record.receivedOn)}`;
}
