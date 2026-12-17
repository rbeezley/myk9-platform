import { describe, expect, it } from 'vitest';

import {
  autoMergeRefusal,
  excludedFiles,
  HOLD_LABEL,
  type PrFacts,
  readPrFacts,
} from './auto-merge.ts';

const base: PrFacts = {
  draft: false,
  labels: [],
  files: ['apps/myk9show/src/pages/Home/Home.tsx'],
  approvalsActive: true,
};

describe('autoMergeRefusal', () => {
  it('allows an everyday app change', () => {
    expect(autoMergeRefusal(base)).toBeUndefined();
  });

  it('allows docs that name a keyword topic', () => {
    expect(autoMergeRefusal({ ...base, files: ['docs/user-guides/pricing.md'] })).toBeUndefined();
  });

  it.each([
    ['standing approvals off', { approvalsActive: false }],
    ['draft', { draft: true }],
    ['hold label', { labels: [HOLD_LABEL] }],
    ['no files', { files: [] }],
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
  ])('refuses %s', file => {
    expect(excludedFiles([file])).toEqual([file]);
    expect(autoMergeRefusal({ ...base, files: [base.files[0]!, file] })).toContain(file);
  });
});

describe('readPrFacts', () => {
  const block =
    '```standing-approvals\nstatus: ACTIVE\ntest-clubs:\n  - 11111111-1111-4111-8111-111111111111\n```\n';
  const run = (view: object, files: object[]) => (args: string[]) =>
    args[1]!.includes('/files') ? JSON.stringify(files) : JSON.stringify(view);

  it('reads draft, labels, files and the switch', () => {
    const facts = readPrFacts(
      7,
      run({ draft: false, state: 'open', labels: [{ name: 'x' }], changed_files: 1 }, [
        { filename: 'a.ts' },
      ]),
      block
    );
    expect(facts).toEqual({ draft: false, labels: ['x'], files: ['a.ts'], approvalsActive: true });
  });

  it('counts the old name of a rename', () => {
    const facts = readPrFacts(
      7,
      run({ draft: false, state: 'open', labels: [], changed_files: 1 }, [
        { filename: 'docs/a.md', previous_filename: 'supabase/migrations/x.sql' },
      ]),
      block
    );
    expect(typeof facts === 'object' && excludedFiles(facts.files)).toEqual([
      'supabase/migrations/x.sql',
    ]);
  });

  it('cannot decide on a malformed approvals block or a short file list', () => {
    expect(typeof readPrFacts(7, run({}, []), 'nothing')).toBe('string');
    expect(
      typeof readPrFacts(
        7,
        run({ draft: false, state: 'open', labels: [], changed_files: 3 }, [{ filename: 'a' }]),
        block
      )
    ).toBe('string');
  });
});
