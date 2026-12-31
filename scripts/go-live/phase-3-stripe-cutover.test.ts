import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildPhase3Checks,
  checkMp04SourceGate,
  checkRunbookCoverage,
  checkStripePlatformRunbook,
  checkWebhookEventDocs,
} from './phase-3-stripe-cutover';

const STRIPE_CUSTOMER = 'apps/myk9show/supabase/functions/_shared/stripeCustomer.ts';
const STRIPE_CUSTOMER_SOURCE =
  ".eq('livemode', stripeLivemode); (error as { code?: string }).code === 'resource_missing'";

const PAYOUT_GUARD = 'apps/myk9show/supabase/functions/cron-process-payouts/processShow.ts';
const PAYOUT_GUARD_SOURCE =
  'find(row => row.livemode === stripeLivemode); if (!account && mismatchedAccount) { summary.mode_mismatch++; }';
const PAYOUT_COUNTER_ONLY = 'const summary = { mode_mismatch: 0 };';

const WEBHOOK_SOURCE = `// STRIPE_CONNECT_WEBHOOK_SECRET
async function handleEvent(event) {
  switch (event.type) {
    case 'charge.refunded':
    case 'account.updated':
    case 'account.application.deauthorized':
      break;
    default:
  }
}`;

const eventBlocks = (account: string): string =>
  [
    '<!-- stripe-events:account -->',
    account,
    '<!-- /stripe-events -->',
    '<!-- stripe-events:connect -->',
    '`account.updated`, `account.application.deauthorized`',
    '<!-- /stripe-events -->',
  ].join('\n');

function makeRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'myk9-phase3-'));
  mkdirSync(path.join(root, 'supabase/migrations'), { recursive: true });
  mkdirSync(path.join(root, 'apps/myk9show/supabase/functions/_shared'), { recursive: true });
  for (const dir of [
    'stripe-checkout',
    'stripe-customer-portal',
    'stripe-connect-onboard',
    'stripe-webhook',
    'cron-process-payouts',
  ]) {
    mkdirSync(path.join(root, `apps/myk9show/supabase/functions/${dir}`), { recursive: true });
  }
  mkdirSync(path.join(root, 'docs/operations'), { recursive: true });
  return root;
}

function writeCompleteRoot(root: string): void {
  writeFileSync(
    path.join(root, 'supabase/migrations/001_livemode.sql'),
    'alter table public.stripe_customers add column livemode boolean;'
  );
  writeFileSync(path.join(root, STRIPE_CUSTOMER), STRIPE_CUSTOMER_SOURCE);
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/stripe-checkout/index.ts'),
    "import { getOrCreateStripeCustomer } from '../_shared/stripeCustomer.ts'; .eq('livemode', isLive);"
  );
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/stripe-customer-portal/index.ts'),
    ".eq('livemode', isLive);"
  );
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/stripe-connect-onboard/index.ts'),
    ".eq('livemode', isLive);"
  );
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/cron-process-payouts/index.ts'),
    PAYOUT_COUNTER_ONLY
  );
  writeFileSync(path.join(root, PAYOUT_GUARD), PAYOUT_GUARD_SOURCE);
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/stripe-webhook/index.ts'),
    WEBHOOK_SOURCE
  );
  writeFileSync(
    path.join(root, 'apps/myk9show/supabase/functions/_shared/connectAccountMapper.ts'),
    'export function accountToRowPatch() { return { livemode }; }'
  );
  writeFileSync(
    path.join(root, 'docs/operations/go-live-runbook.md'),
    [
      '3.1',
      '3.2',
      '3.3',
      '3.4',
      '3.5',
      '3.6',
      '3.7',
      '3.8',
      '3.9',
      '3.10',
      '3.11',
      'sk_live_',
      'whsec_',
      'STRIPE_CONNECT_WEBHOOK_SECRET=whsec_',
      'PAYOUT_CRON_SECRET',
      'delete from public.stripe_customers',
      'delete from public.club_stripe_accounts',
      eventBlocks('`charge.refunded`'),
    ].join('\n')
  );
  writeFileSync(
    path.join(root, 'docs/operations/stripe-platform-setup.md'),
    [
      'Payout schedule → Manual',
      'go-live-runbook.md) **3.4**',
      'STRIPE_SECRET_KEY=sk_live_',
      'STRIPE_WEBHOOK_SECRET=whsec_',
      'STRIPE_CONNECT_WEBHOOK_SECRET=whsec_',
      'low-value entry payment + refund',
      eventBlocks('`charge.refunded`'),
    ].join('\n')
  );
}

describe('phase 3 stripe cutover preflight', () => {
  it('passes when all local source markers are present', () => {
    const root = makeRoot();
    writeCompleteRoot(root);

    expect(buildPhase3Checks(root).every(check => check.status === 'ok')).toBe(true);
  });

  it('blocks when MP-04 mode-scoping markers are absent', () => {
    const root = makeRoot();
    writeFileSync(
      path.join(root, 'supabase/migrations/001.sql'),
      'create table public.stripe_customers(id uuid);'
    );

    expect(checkMp04SourceGate(root)).toMatchObject({
      key: 'mp04_mode_scoping_source_gate',
      status: 'fail',
    });
  });

  it('passes on this repository', () => {
    expect(checkMp04SourceGate(path.resolve(__dirname, '../..'))).toEqual({
      key: 'mp04_mode_scoping_source_gate',
      status: 'ok',
      detail: 'mode-scoping source markers present',
    });
  });

  it('names the shared customer module when its stale-customer recovery is gone', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(path.join(root, STRIPE_CUSTOMER), ".eq('livemode', stripeLivemode);");

    expect(checkMp04SourceGate(root)).toEqual({
      key: 'mp04_mode_scoping_source_gate',
      status: 'fail',
      detail: `missing: resource_missing in ${STRIPE_CUSTOMER}`,
    });
  });

  it('does not count a marker that sits in a different file', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(path.join(root, STRIPE_CUSTOMER), ".eq('livemode', stripeLivemode);");
    writeFileSync(
      path.join(root, 'apps/myk9show/supabase/functions/stripe-checkout/index.ts'),
      "import { getOrCreateStripeCustomer } from '../_shared/stripeCustomer.ts'; .eq('livemode', isLive); resource_missing"
    );

    expect(checkMp04SourceGate(root)).toMatchObject({ status: 'fail' });
  });

  it('blocks when checkout stops using the shared customer module', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(
      path.join(root, 'apps/myk9show/supabase/functions/stripe-checkout/index.ts'),
      ".eq('livemode', isLive);"
    );

    expect(checkMp04SourceGate(root)).toEqual({
      key: 'mp04_mode_scoping_source_gate',
      status: 'fail',
      detail:
        "missing: from '../_shared/stripeCustomer.ts' in apps/myk9show/supabase/functions/stripe-checkout/index.ts",
    });
  });

  it('blocks when the payout mode guard is gone even though the counter remains', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(path.join(root, PAYOUT_GUARD), PAYOUT_COUNTER_ONLY);

    expect(checkMp04SourceGate(root)).toEqual({
      key: 'mp04_mode_scoping_source_gate',
      status: 'fail',
      detail: `missing: row.livemode === stripeLivemode in ${PAYOUT_GUARD}, summary.mode_mismatch++ in ${PAYOUT_GUARD}`,
    });
  });

  it('lists every handled webhook event in both docs of this repository', () => {
    expect(checkWebhookEventDocs(path.resolve(__dirname, '../..'))).toMatchObject({
      status: 'ok',
    });
  });

  it('names the doc and the event when a list and the code differ', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(
      path.join(root, 'docs/operations/stripe-platform-setup.md'),
      eventBlocks('`refund.failed`')
    );

    expect(checkWebhookEventDocs(root)).toEqual({
      key: 'webhook_event_docs',
      status: 'fail',
      detail:
        'docs/operations/stripe-platform-setup.md account list is missing charge.refunded; ' +
        'docs/operations/stripe-platform-setup.md account list has unhandled refund.failed',
    });
  });

  it('detects missing Phase 3 runbook steps', () => {
    const root = makeRoot();
    writeFileSync(path.join(root, 'docs/operations/go-live-runbook.md'), '3.1');

    expect(checkRunbookCoverage(root)).toMatchObject({
      key: 'phase3_runbook_step_coverage',
      status: 'fail',
    });
  });

  it('names the connected-accounts webhook secret when a cutover runbook drops it', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(
      path.join(root, 'docs/operations/stripe-platform-setup.md'),
      [
        'Payout schedule → Manual',
        'go-live-runbook.md) **3.4**',
        'STRIPE_SECRET_KEY=sk_live_',
        'STRIPE_WEBHOOK_SECRET=whsec_',
        'low-value entry payment + refund',
      ].join('\n')
    );

    expect(checkStripePlatformRunbook(root)).toEqual({
      key: 'stripe_platform_runbook_coverage',
      status: 'fail',
      detail: 'missing: STRIPE_CONNECT_WEBHOOK_SECRET=whsec_',
    });
  });

  it('blocks when Task 6.3 drops its pointer to the runbook purge step', () => {
    const root = makeRoot();
    writeCompleteRoot(root);
    writeFileSync(
      path.join(root, 'docs/operations/stripe-platform-setup.md'),
      [
        'Run this from [`go-live-runbook.md`](go-live-runbook.md) Phase 3, not on its own.',
        'Payout schedule → Manual',
        'STRIPE_SECRET_KEY=sk_live_',
        'STRIPE_WEBHOOK_SECRET=whsec_',
        'STRIPE_CONNECT_WEBHOOK_SECRET=whsec_',
        'low-value entry payment + refund',
      ].join('\n')
    );

    expect(checkStripePlatformRunbook(root)).toEqual({
      key: 'stripe_platform_runbook_coverage',
      status: 'fail',
      detail: 'missing: go-live-runbook.md) **3.4**',
    });
  });
});
