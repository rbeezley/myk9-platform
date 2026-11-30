import { describe, it, expect } from 'vitest';
import { signInActionIds, SIGN_IN_ACTION_LABELS } from './signInActionState';
import type { PersonSignInStatusRow, SignInStatusQuery } from './signInStatusRows';

const ready = (row: Partial<PersonSignInStatusRow>): SignInStatusQuery => ({
  status: 'ready',
  row: { has_account: true, email_confirmed_at: null, last_sign_in_at: null, ...row },
});

describe('signInActionIds (MYK9-2559 state table)', () => {
  it('offers Send Invitation when there is no account', () => {
    expect(signInActionIds(true, ready({ has_account: false }))).toEqual(['send-invitation']);
  });

  it('offers the sign-in link and the password reset once confirmed', () => {
    expect(signInActionIds(true, ready({ email_confirmed_at: '2026-11-01T00:00:00Z' }))).toEqual([
      'send-sign-in-link',
      'send-password-reset',
    ]);
  });

  it('offers Send Invitation to an unconfirmed account she was invited to', () => {
    expect(signInActionIds(true, ready({ invited_at: '2026-11-20T00:00:00Z' }))).toEqual([
      'send-invitation',
    ]);
  });

  it.each([
    ['null', { invited_at: null }],
    ['absent', {}],
  ])('offers only the password reset to an unconfirmed self-signup (invited_at %s)', (_l, row) => {
    expect(signInActionIds(true, ready(row))).toEqual(['send-password-reset']);
  });

  it('never offers a resend of the confirmation', () => {
    const everything = [
      signInActionIds(true, ready({ has_account: false })),
      signInActionIds(true, ready({ email_confirmed_at: '2026-11-01T00:00:00Z' })),
      signInActionIds(true, ready({ invited_at: '2026-11-20T00:00:00Z' })),
      signInActionIds(true, ready({})),
    ].flat();
    expect(everything.map(id => SIGN_IN_ACTION_LABELS[id]).join('|')).not.toMatch(/confirmation/i);
  });

  it.each([
    ['loading', { status: 'loading' }],
    ['unavailable', { status: 'unavailable' }],
    ['missing', { status: 'missing' }],
    ['no read', null],
  ] as const)('offers nothing while the read is %s', (_label, query) => {
    expect(signInActionIds(true, query as SignInStatusQuery)).toEqual([]);
  });

  it('offers nothing to a viewer who is not a site admin', () => {
    expect(signInActionIds(false, ready({ has_account: false }))).toEqual([]);
  });

  it('labels the three items', () => {
    expect(SIGN_IN_ACTION_LABELS).toEqual({
      'send-invitation': 'Send Invitation',
      'send-sign-in-link': 'Send Sign-In Link',
      'send-password-reset': 'Send password reset',
    });
  });
});
