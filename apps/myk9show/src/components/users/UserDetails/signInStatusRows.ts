/**
 * Account-block rows that answer "why can't this person sign in" (MYK9-2559).
 *
 * Pure: the view passes in what it knows and gets display rows back. A site admin sees the
 * server's answer (account, email confirmed, last sign-in); everyone else sees the one
 * row they always did. An unresolved read is its own state, never "No account".
 */
import { formatShortDate } from '@/lib/format/dates';

export interface PersonSignInStatusRow {
  has_account: boolean;
  email_confirmed_at: string | null;
  last_sign_in_at: string | null;
  /**
   * Set when an admin invited the identity; null for a self-signup or no account. Absent
   * until migration 20261130054300 is applied, so read it as `invited_at != null`.
   */
  invited_at?: string | null;
}

export type SignInStatusQuery =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'missing' }
  | { status: 'ready'; row: PersonSignInStatusRow }
  | null;

export interface SignInRow {
  label: string;
  value: string | null;
}

interface SignInStatusInput {
  isSiteAdmin: boolean;
  suspended: boolean;
  /** `person.user_id`, the mapped people.auth_user_id. Used only for the non-admin row. */
  hasUserId: boolean;
  query: SignInStatusQuery;
}

function accountValue(query: Exclude<SignInStatusQuery, null>): string {
  switch (query.status) {
    case 'loading':
      return 'Checking sign-in status';
    case 'unavailable':
      return 'Needs a connection';
    case 'missing':
      return 'Not saved to myK9Show yet';
    case 'ready': {
      const { row } = query;
      if (!row.has_account) return 'No account';
      return row.email_confirmed_at
        ? `Email confirmed on ${formatShortDate(row.email_confirmed_at)}`
        : 'Email not confirmed';
    }
  }
}

export function signInStatusRows({
  isSiteAdmin,
  suspended,
  hasUserId,
  query,
}: SignInStatusInput): SignInRow[] {
  const suspendedRow: SignInRow = { label: 'Sign-In Access', value: 'Suspended' };
  if (!isSiteAdmin || !query) {
    return [
      suspended
        ? suspendedRow
        : { label: 'Sign-In Access', value: hasUserId ? 'Can sign in' : 'No account' },
    ];
  }

  const rows: SignInRow[] = [{ label: 'Account', value: accountValue(query) }];
  if (query.status === 'ready' && query.row.has_account) {
    rows.push({
      label: 'Last sign-in',
      value: query.row.last_sign_in_at ? formatShortDate(query.row.last_sign_in_at) : 'Never',
    });
  }
  if (suspended) rows.push(suspendedRow);
  return rows;
}
