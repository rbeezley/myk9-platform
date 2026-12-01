import { describe, it, expect } from 'vitest';
import { signInStatusRows } from './signInStatusRows';

const confirmedRow = {
  has_account: true,
  email_confirmed_at: '2026-11-20T15:00:00Z',
  last_sign_in_at: '2026-11-25T15:00:00Z',
  account_status: 'active',
  invited_at: null,
};

describe('signInStatusRows', () => {
  it('gives a non-site-admin exactly the old single row', () => {
    expect(
      signInStatusRows({ isSiteAdmin: false, suspended: false, hasUserId: true, query: null })
    ).toEqual([{ label: 'Sign-In Access', value: 'Can sign in' }]);
    expect(
      signInStatusRows({ isSiteAdmin: false, suspended: false, hasUserId: false, query: null })
    ).toEqual([{ label: 'Sign-In Access', value: 'No account' }]);
    expect(
      signInStatusRows({ isSiteAdmin: false, suspended: true, hasUserId: true, query: null })
    ).toEqual([{ label: 'Sign-In Access', value: 'Suspended' }]);
  });

  const admin = (query: Parameters<typeof signInStatusRows>[0]['query'], suspended = false) =>
    signInStatusRows({ isSiteAdmin: true, suspended, hasUserId: true, query });

  it.each([
    [
      'no account',
      { has_account: false, email_confirmed_at: null, last_sign_in_at: null, invited_at: null },
      [{ label: 'Account', value: 'No account' }],
    ],
    [
      'unconfirmed, never signed in',
      { has_account: true, email_confirmed_at: null, last_sign_in_at: null, invited_at: null },
      [
        { label: 'Account', value: 'Email not confirmed' },
        { label: 'Last sign-in', value: 'Never' },
      ],
    ],
    [
      'confirmed with a sign-in',
      confirmedRow,
      [
        { label: 'Account', value: 'Email confirmed on Nov 20, 2026' },
        { label: 'Last sign-in', value: 'Nov 25, 2026' },
      ],
    ],
  ])('maps %s', (_name, row, expected) => {
    expect(admin({ status: 'ready', row: { ...confirmedRow, ...row } })).toEqual(expected);
  });

  it('adds the existing Suspended wording when suspended', () => {
    expect(admin({ status: 'ready', row: confirmedRow }, true)).toEqual([
      { label: 'Account', value: 'Email confirmed on Nov 20, 2026' },
      { label: 'Last sign-in', value: 'Nov 25, 2026' },
      { label: 'Sign-In Access', value: 'Suspended' },
    ]);
  });

  it('says it is checking while loading', () => {
    expect(admin({ status: 'loading' })).toEqual([
      { label: 'Account', value: 'Checking sign-in status' },
    ]);
  });

  it('says it needs a connection on error or offline, never a guess', () => {
    expect(admin({ status: 'unavailable' })).toEqual([
      { label: 'Account', value: 'Needs a connection' },
    ]);
  });

  it('does not guess when the server has no row for this person', () => {
    expect(admin({ status: 'missing' })).toEqual([
      { label: 'Account', value: 'Not saved to myK9Show yet' },
    ]);
  });

  it('keeps Suspended visible even while unresolved', () => {
    expect(admin({ status: 'unavailable' }, true)).toEqual([
      { label: 'Account', value: 'Needs a connection' },
      { label: 'Sign-In Access', value: 'Suspended' },
    ]);
  });
});
