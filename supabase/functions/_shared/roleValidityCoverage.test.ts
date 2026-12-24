import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROLE_VALIDITY_PATHS = [
  '../admin-generate-reset-link/generateResetLinkHandler.ts',
  '../admin-delete-user/deleteUserHandler.ts',
  '../admin-merge-people/mergePeopleHandler.ts',
  '../admin-invite-user/inviteUserHandler.ts',
  '../push-trigger-chat-message/recipients.ts',
  '../push-trigger-support-message/recipients.ts',
  '../send-access-request-emails/records.ts',
  '../push-trigger-announcement/audience.ts',
];

describe('privileged Edge role-validity coverage', () => {
  // MYK9-1999: send-registration-email reads no user_roles row. It asks the database's own
  // predicates (can_manage_show, is_show_secretary), which apply is_active and expires_at.
  it('send-registration-email decides through the database predicates', () => {
    const source = readFileSync(join(__dirname, '../send-registration-email/index.ts'), 'utf8');
    expect(source).not.toContain("from('user_roles')");
    expect(source).toContain('resolveShowManager');
  });

  // MYK9-2633: the four send functions read no user_roles row either. Each asks the server's
  // show rule (can_manage_show) through the shared helper, which applies is_active and
  // expires_at in SQL, so no edge copy of the role list is left to drift.
  it.each([
    '../send-lifecycle-email/lifecycle-email-handler.ts',
    '../send-targeted-message/targeted-message-handler.ts',
    '../send-targeted-message/targeting.ts',
    '../send-email/authz.ts',
    '../send-results/authz.ts',
  ])('asks the server show rule, not user_roles: %s', relativePath => {
    const source = readFileSync(join(__dirname, relativePath), 'utf8');
    expect(source).not.toContain("from('user_roles')");
    expect(source).not.toMatch(/roles!inner|'site_admin'|'club_admin'|'secretary'/);
  });

  it.each([
    '../send-lifecycle-email/lifecycle-email-handler.ts',
    '../send-targeted-message/targeted-message-handler.ts',
    '../send-email/authz.ts',
    '../send-results/authz.ts',
  ])('decides through assertShowStaff: %s', relativePath => {
    const source = readFileSync(join(__dirname, relativePath), 'utf8');
    expect(source).toContain("from '../_shared/showStaffAuthz.ts'");
    expect(source).toContain('assertShowStaff(');
  });

  it.each(ROLE_VALIDITY_PATHS)('uses the shared role-validity helper: %s', relativePath => {
    const source = readFileSync(join(__dirname, relativePath), 'utf8');

    expect(source).toContain("from '../_shared/roleValidity.ts'");
    expect(source).toContain('applyActiveRoleValidity');
  });
});
