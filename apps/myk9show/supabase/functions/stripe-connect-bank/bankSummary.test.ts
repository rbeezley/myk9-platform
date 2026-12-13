import { describe, expect, it } from 'vitest';
import { summarizeClubBank } from './bankSummary';

const bank = (fields: Record<string, unknown>) => ({
  object: 'bank_account',
  bank_name: 'STRIPE TEST BANK',
  last4: '6789',
  routing_number: '110000000',
  fingerprint: 'fp_secret',
  default_for_currency: true,
  currency: 'usd',
  ...fields,
});

describe('summarizeClubBank (MYK9-1984)', () => {
  it('returns only the bank name, last four and the sign-in email', () => {
    const summary = summarizeClubBank({
      email: 'treasurer@club.org',
      external_accounts: { data: [bank({})] },
    });
    expect(summary).toEqual({
      destination: { kind: 'bank', name: 'STRIPE TEST BANK', last4: '6789' },
      signInEmail: 'treasurer@club.org',
    });
    expect(JSON.stringify(summary)).not.toMatch(/110000000|fp_secret|routing/);
  });

  it('shows the USD default, never the first listed', () => {
    const summary = summarizeClubBank({
      external_accounts: {
        data: [
          bank({ last4: '1111', default_for_currency: false }),
          bank({ last4: '2222', bank_name: 'SECOND BANK' }),
        ],
      },
    });
    expect(summary.destination).toEqual({ kind: 'bank', name: 'SECOND BANK', last4: '2222' });
  });

  it('reads only the USD payout account, never another currency’s default', () => {
    const summary = summarizeClubBank({
      external_accounts: {
        data: [
          bank({ last4: '3333', bank_name: 'CAD BANK', currency: 'cad' }),
          bank({ last4: '4444', bank_name: 'USD BANK', currency: 'usd' }),
        ],
      },
    });
    expect(summary.destination).toEqual({ kind: 'bank', name: 'USD BANK', last4: '4444' });
    // No USD account Stripe marks as default (even a lone one marked false): unknown, not a guess.
    expect(
      summarizeClubBank({
        external_accounts: { data: [bank({ last4: '1111', default_for_currency: false })] },
      }).destination
    ).toBeNull();
    expect(
      summarizeClubBank({ external_accounts: { data: [bank({ currency: 'cad' })] } }).destination
    ).toBeNull();
  });

  it('reads a debit card by its brand', () => {
    const summary = summarizeClubBank({
      external_accounts: {
        data: [
          {
            object: 'card',
            brand: 'Visa',
            last4: '4242',
            currency: 'usd',
            default_for_currency: true,
          },
        ],
      },
    });
    expect(summary.destination).toEqual({ kind: 'card', name: 'Visa', last4: '4242' });
  });

  it('says nothing rather than something wrong', () => {
    expect(summarizeClubBank({})).toEqual({ destination: null, signInEmail: null });
    expect(summarizeClubBank({ external_accounts: null, email: '  ' })).toEqual({
      destination: null,
      signInEmail: null,
    });
    // A last4 that is not four digits is not shown.
    expect(summarizeClubBank({ external_accounts: { data: [bank({ last4: '12' })] } })).toEqual({
      destination: null,
      signInEmail: null,
    });
    expect(
      summarizeClubBank({ external_accounts: { data: [bank({ bank_name: null })] } }).destination
    ).toEqual({ kind: 'bank', name: null, last4: '6789' });
  });
});
