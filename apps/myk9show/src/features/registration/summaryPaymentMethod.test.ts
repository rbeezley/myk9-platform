import { describe, expect, it } from 'vitest';
import { summaryPaymentMethod } from './secretaryReceivedPayment';

describe('summaryPaymentMethod (MYK9-3798)', () => {
  it('states no method while received money has no cash or check picked', () => {
    expect(summaryPaymentMethod('secretary_paid', undefined)).toBe('');
  });

  it('keeps the method once cash or check is picked, and every other method as it is', () => {
    expect(summaryPaymentMethod('secretary_paid', 'check')).toBe('secretary_paid');
    expect(summaryPaymentMethod('group_payment', undefined)).toBe('group_payment');
  });
});
