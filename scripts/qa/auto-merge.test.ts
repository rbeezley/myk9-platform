import { describe, expect, it } from 'vitest';

import {
  armMutation,
  autoMergeRefusal,
  excludedFiles,
  HOLD_LABEL,
  type PrFacts,
  readPrFacts,
  sweepArmed,
} from './auto-merge.ts';

const base: PrFacts = {
  draft: false,
  labels: [],
  files: ['apps/myk9show/src/styles/theme.css'],
  approvalsActive: true,
  baseRef: 'main',
};

describe('autoMergeRefusal', () => {
  it('allows an everyday style change', () => {
    expect(autoMergeRefusal(base)).toBeUndefined();
  });

  it('allows a user guide', () => {
    expect(autoMergeRefusal({ ...base, files: ['docs/user-guides/judge.md'] })).toBeUndefined();
  });

  it.each([
    ['standing approvals off', { approvalsActive: false }],
    ['draft', { draft: true }],
    ['hold label', { labels: [HOLD_LABEL] }],
    ['no files', { files: [] }],
    ['stacked base', { baseRef: 'feature' }],
  ])('refuses: %s', (_name, patch) => {
    expect(autoMergeRefusal({ ...base, ...patch })).toBeTypeOf('string');
  });

  it.each([
    'supabase/migrations/20261217120000_x.sql',
    'supabase/functions/stripe-checkout/index.ts',
    'apps/myk9show/src/features/payments/PayButton.tsx',
    'apps/myk9show/src/features/entries/refundDialog.tsx',
    'apps/myk9show/src/lib/auth/session.ts',
    'apps/myk9show/src/pages/Ringside/Scoring.tsx',
    'scripts/qa/review-gate.ts',
    '.github/workflows/ci.yml',
    'packages/replication/src/index.ts',
    'package.json',
    'CLAUDE.md',
    'apps/myk9show/src/features/financial/entryAccounting.ts',
    'apps/myk9show/src/components/reports/financialReportTotals.ts',
    'apps/myk9show/src/components/admin/users/bulkRoleRunner.ts',
    'docs/agents/standing-approvals.md',
    'vercel.json',
    'apps/myk9show/src/features/step-up/StepUp.tsx',
    'apps/myk9show/src/pages/exhibitor/AmountDueSection.tsx',
    'apps/myk9show/src/components/Button.tsx',
    'apps/myk9show/src/routes/anonymousAccessBoundary.ts',
  ])('refuses %s', file => {
    expect(excludedFiles([file])).toEqual([file]);
    expect(autoMergeRefusal({ ...base, files: [base.files[0]!, file] })).toContain(file);
  });
});

describe('readPrFacts', () => {
  const block =
    '```standing-approvals\nstatus: ACTIVE\ntest-clubs:\n  - 11111111-1111-4111-8111-111111111111\n```\n';
  const view = {
    draft: false,
    state: 'open',
    node_id: 'PR_1',
    base: { ref: 'main' },
    auto_merge: null,
    labels: [],
    changed_files: 1,
  };
  const run = (view: object, files: object[]) => (args: string[]) =>
    args[1]!.includes('/files') ? JSON.stringify(files) : JSON.stringify(view);

  it('reads draft, labels, files and the switch', () => {
    const facts = readPrFacts(
      7,
      run({ ...view, labels: [{ name: 'x' }] }, [{ filename: 'a.ts' }]),
      block
    );
    expect(facts).toEqual({
      draft: false,
      labels: ['x'],
      files: ['a.ts'],
      approvalsActive: true,
      baseRef: 'main',
      armed: false,
      nodeId: 'PR_1',
    });
  });

  it('counts the old name of a rename', () => {
    const facts = readPrFacts(
      7,
      run({ ...view, labels: [] }, [
        { filename: 'docs/user-guides/a.md', previous_filename: 'supabase/migrations/x.sql' },
      ]),
      block
    );
    expect(typeof facts === 'object' && excludedFiles(facts.files)).toEqual([
      'supabase/migrations/x.sql',
    ]);
  });

  it('reports an armed PR and a base branch', () => {
    const facts = readPrFacts(
      7,
      run({ ...view, auto_merge: { merge_method: 'squash' }, base: { ref: 'x' } }, [
        { filename: 'a.ts' },
      ]),
      block
    );
    expect(facts).toMatchObject({ armed: true, baseRef: 'x' });
  });

  it('cannot decide on a malformed approvals block or a short file list', () => {
    expect(typeof readPrFacts(7, run({}, []), 'nothing')).toBe('string');
    expect(
      typeof readPrFacts(
        7,
        run({ ...view, labels: [], changed_files: 3 }, [{ filename: 'a' }]),
        block
      )
    ).toBe('string');
  });
});

describe('armMutation', () => {
  it('uses the documented GraphQL mutation with a squash merge', () => {
    expect(armMutation('PR_1')).toBe(
      'mutation { enablePullRequestAutoMerge(input: {pullRequestId: "PR_1", mergeMethod: SQUASH}) { clientMutationId } }'
    );
  });
});

describe('sweepArmed', () => {
  it('keeps disarming after one failure and reports it', () => {
    const done: string[] = [];
    const code = sweepArmed(
      [
        { node_id: 'A', number: 1, auto_merge: {} },
        { node_id: 'B', number: 2, auto_merge: null },
        { node_id: 'C', number: 3, auto_merge: {} },
        { node_id: 'D', number: 4, auto_merge: {} },
      ],
      id => {
        if (id === 'C') throw new Error('boom');
        done.push(id);
      }
    );
    expect(done).toEqual(['A', 'D']);
    expect(code).toBe(2);
  });

  it('succeeds when every armed PR is disarmed', () => {
    expect(sweepArmed([{ node_id: 'A', number: 1, auto_merge: {} }], () => undefined)).toBe(0);
  });
});
