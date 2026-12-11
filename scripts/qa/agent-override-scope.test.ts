import { describe, expect, it } from 'vitest';
import { agentOverrideRefusal } from './agent-override-scope.ts';

const EVERYDAY = ['apps/myk9show/src/styles/theme.css', 'docs/user-guides/judge.md'];

describe('agentOverrideRefusal', () => {
  it('allows a convergence stop on everyday files', () => {
    expect(
      agentOverrideRefusal('convergence stop — 3 rounds, same path', EVERYDAY)
    ).toBeUndefined();
  });

  it.each(['Codex unavailable — usage limit', 'I was busy', ''])(
    'refuses the reason %j',
    reason => {
      expect(agentOverrideRefusal(reason, EVERYDAY)).toContain('convergence stop');
    }
  );

  it.each([
    'supabase/migrations/20261210174500_x.sql',
    'supabase/functions/stripe-approve-refund/index.ts',
    'apps/myk9show/src/features/payments/Fees.tsx',
    'apps/myk9show/src/auth/permissions.ts',
    'apps/myk9show/src/features/ringside/Card.tsx',
    'apps/myk9show/src/pages/CheckIn.tsx',
    'apps/myk9show/src/pages/AtShowScoresheetPage.tsx',
    'apps/myk9show/src/services/replication/ReplicatedEntriesTable.writes.ts',
    'apps/myk9show/src/hooks/useClassEntryFee.ts',
    'supabase/functions/validate-passcode/index.ts',
    'package.json',
    'apps/myk9show/src/components/SubscriptionManager.tsx',
    'apps/myk9show/src/pages/ShowUsesSwitches.tsx',
    'docs/operations/post-payout-clawback.md',
    'docs/PLAYBOOK.md',
    'apps/myk9show/src/components/admin/AdminDeleteUserDialog.tsx',
    'apps/myk9show/src/components/entries/DeskPullActions.tsx',
    'apps/myk9show/src/features/financial/financialReconciliation.ts',
    'apps/myk9show/src/routes/anonymousAccessBoundary.ts',
    'scripts/cloud/review-publication.ts',
    'apps/myk9show/src/utils/unlisted.ts',
    'scripts/qa/post-review-gate.sh',
    '.github/workflows/ci.yml',
    'CLAUDE.md',
  ])('refuses a convergence stop when the PR touches %s', file => {
    expect(agentOverrideRefusal('convergence stop — 3 rounds', [...EVERYDAY, file])).toContain(
      file
    );
  });
});
