import { describe, expect, it } from 'vitest';
import { fromAny } from '@total-typescript/shoehorn';
import type { UserPermissionsResponse } from '@/types/rbac-types';
import { rbacTrustedUntil } from './roleAssignment';

function answer(
  ...grants: Array<{ is_active: boolean; expires_at: string | null }>
): UserPermissionsResponse {
  return fromAny({
    roles: grants,
    permissions: [],
    effectivePermissions: [],
    effectivePermissionScopes: [],
  });
}

describe('rbacTrustedUntil', () => {
  it('is null when there are no grants', () => {
    expect(rbacTrustedUntil(answer())).toBeNull();
  });

  it('is null when no active grant expires', () => {
    expect(rbacTrustedUntil(answer({ is_active: true, expires_at: null }))).toBeNull();
  });

  it('returns a future expiry', () => {
    expect(
      rbacTrustedUntil(answer({ is_active: true, expires_at: '2999-01-01T00:00:00.000Z' }))
    ).toBe(Date.parse('2999-01-01T00:00:00.000Z'));
  });

  it('returns a past expiry as is, so the caller can tell it already passed', () => {
    expect(
      rbacTrustedUntil(answer({ is_active: true, expires_at: '2000-01-01T00:00:00.000Z' }))
    ).toBe(Date.parse('2000-01-01T00:00:00.000Z'));
  });

  it('takes the earliest expiry and ignores a grant that never expires', () => {
    expect(
      rbacTrustedUntil(
        answer(
          { is_active: true, expires_at: null },
          { is_active: true, expires_at: '2999-06-01T00:00:00.000Z' },
          { is_active: true, expires_at: '2999-03-01T00:00:00.000Z' }
        )
      )
    ).toBe(Date.parse('2999-03-01T00:00:00.000Z'));
  });

  it('ignores an inactive grant', () => {
    expect(
      rbacTrustedUntil(
        answer(
          { is_active: false, expires_at: '2000-01-01T00:00:00.000Z' },
          { is_active: true, expires_at: '2999-01-01T00:00:00.000Z' }
        )
      )
    ).toBe(Date.parse('2999-01-01T00:00:00.000Z'));
  });

  it('counts an unparseable expires_at as no expiry', () => {
    expect(rbacTrustedUntil(answer({ is_active: true, expires_at: 'not a date' }))).toBeNull();
  });
});
