import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export type Phase3Status = 'ok' | 'fail';

export interface Phase3Check {
  key: string;
  status: Phase3Status;
  detail: string;
}

interface CliOptions {
  allowBlocked: boolean;
  rootDir: string;
}

const STRIPE_FUNCTIONS = [
  'apps/myk9show/supabase/functions/stripe-checkout/index.ts',
  'apps/myk9show/supabase/functions/stripe-customer-portal/index.ts',
  'apps/myk9show/supabase/functions/stripe-connect-onboard/index.ts',
  'apps/myk9show/supabase/functions/stripe-webhook/index.ts',
  'apps/myk9show/supabase/functions/cron-process-payouts/index.ts',
] as const;

export function buildPhase3Checks(rootDir: string): Phase3Check[] {
  return [
    checkMp04SourceGate(rootDir),
    checkStripeFunctionsPresent(rootDir),
    checkRunbookCoverage(rootDir),
    checkStripePlatformRunbook(rootDir),
    checkConnectWebhookSource(rootDir),
    checkWebhookEventDocs(rootDir),
  ];
}

const FUNCTIONS_DIR = 'apps/myk9show/supabase/functions';

// Each MP-04 marker is tied to the file that holds it, so a failure names the file to look in.
// When a refactor moves one of these, move its entry here (MYK9-3630: the stale-customer
// recovery moved to _shared/stripeCustomer.ts and the old repo-wide scan stopped finding it).
const MP04_MARKERS: ReadonlyArray<{ source: string; tokens: readonly string[] }> = [
  { source: 'supabase/migrations', tokens: ['livemode'] },
  {
    // Mode-scoped customer lookup, plus recovery when the saved customer is from the other mode.
    source: `${FUNCTIONS_DIR}/_shared/stripeCustomer.ts`,
    tokens: [".eq('livemode'", 'resource_missing'],
  },
  {
    source: `${FUNCTIONS_DIR}/stripe-checkout/index.ts`,
    tokens: ["from '../_shared/stripeCustomer.ts'", ".eq('livemode'"],
  },
  { source: `${FUNCTIONS_DIR}/stripe-customer-portal/index.ts`, tokens: [".eq('livemode'"] },
  { source: `${FUNCTIONS_DIR}/stripe-connect-onboard/index.ts`, tokens: [".eq('livemode'"] },
  {
    // The guard itself (pick the account for this mode, skip and count otherwise), not the
    // summary counter that index.ts only initializes.
    source: `${FUNCTIONS_DIR}/cron-process-payouts/processShow.ts`,
    tokens: ['row.livemode === stripeLivemode', 'summary.mode_mismatch++'],
  },
  {
    source: `${FUNCTIONS_DIR}/_shared/connectAccountMapper.ts`,
    tokens: ['livemode', 'accountToRowPatch'],
  },
];

export function checkMp04SourceGate(rootDir: string): Phase3Check {
  const missing = MP04_MARKERS.flatMap(({ source, tokens }) => {
    const fullPath = path.join(rootDir, source);
    const text = source.endsWith('.ts') ? readOptional(fullPath) : readTextCorpus(fullPath);
    return missingTokens(text, tokens).map(token => `${token} in ${source}`);
  });

  return {
    key: 'mp04_mode_scoping_source_gate',
    status: missing.length === 0 ? 'ok' : 'fail',
    detail:
      missing.length === 0
        ? 'mode-scoping source markers present'
        : `missing: ${missing.join(', ')}`,
  };
}

export function checkStripeFunctionsPresent(rootDir: string): Phase3Check {
  const missing = STRIPE_FUNCTIONS.filter(file => !existsSync(path.join(rootDir, file)));

  return {
    key: 'stripe_cutover_functions_present',
    status: missing.length === 0 ? 'ok' : 'fail',
    detail:
      missing.length === 0
        ? 'required Stripe functions are present'
        : `missing: ${missing.join(', ')}`,
  };
}

export function checkRunbookCoverage(rootDir: string): Phase3Check {
  const runbook = readOptional(path.join(rootDir, 'docs/operations/go-live-runbook.md'));
  const requiredTokens = [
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
  ];
  const missing = missingTokens(runbook, requiredTokens);

  return {
    key: 'phase3_runbook_step_coverage',
    status: missing.length === 0 ? 'ok' : 'fail',
    detail:
      missing.length === 0
        ? 'Phase 3 runbook step markers are present'
        : `missing: ${missing.join(', ')}`,
  };
}

export function checkStripePlatformRunbook(rootDir: string): Phase3Check {
  const runbook = readOptional(path.join(rootDir, 'docs/operations/stripe-platform-setup.md'));
  const requiredTokens = [
    'Payout schedule → Manual',
    'go-live-runbook.md) **3.4**',
    'STRIPE_SECRET_KEY=sk_live_',
    'STRIPE_WEBHOOK_SECRET=whsec_',
    'STRIPE_CONNECT_WEBHOOK_SECRET=whsec_',
    'low-value entry payment + refund',
  ];
  const missing = missingTokens(runbook, requiredTokens);

  return {
    key: 'stripe_platform_runbook_coverage',
    status: missing.length === 0 ? 'ok' : 'fail',
    detail:
      missing.length === 0
        ? 'Stripe platform live cutover markers are present'
        : `missing: ${missing.join(', ')}`,
  };
}

export function checkConnectWebhookSource(rootDir: string): Phase3Check {
  // The event switch lives in index.ts; the secrets it boots with in webhookContext.ts (MYK9-2423).
  const webhook = ['index.ts', 'webhookContext.ts']
    .map(file =>
      readOptional(path.join(rootDir, 'apps/myk9show/supabase/functions/stripe-webhook', file))
    )
    .join('\n');
  const requiredTokens = [
    'STRIPE_CONNECT_WEBHOOK_SECRET',
    'account.updated',
    'account.application.deauthorized',
  ];
  const missing = missingTokens(webhook, requiredTokens);

  return {
    key: 'connect_webhook_source',
    status: missing.length === 0 ? 'ok' : 'fail',
    detail:
      missing.length === 0
        ? 'connected-account webhook source markers are present'
        : `missing: ${missing.join(', ')}`,
  };
}

const EVENT_DOCS = [
  'docs/operations/go-live-runbook.md',
  'docs/operations/stripe-platform-setup.md',
] as const;

// Delivered by the connected-accounts endpoint; every other handled event belongs to the account one.
const CONNECT_EVENTS: readonly string[] = ['account.updated', 'account.application.deauthorized'];

/**
 * Stripe only sends what an endpoint subscribes to, so each doc's event lists must equal the
 * events `stripe-webhook` handles (MYK9-3837). The lists sit between `stripe-events` comments.
 */
export function checkWebhookEventDocs(rootDir: string): Phase3Check {
  const source = readOptional(path.join(rootDir, FUNCTIONS_DIR, 'stripe-webhook/index.ts'));
  const dispatch = /function handleEvent\([\s\S]*?\n\s*default:/.exec(source)?.[0] ?? '';
  const handled = [...dispatch.matchAll(/case\s+['"]([^'"]+)['"]/g)].map(match => match[1] ?? '');

  const problems =
    handled.length === 0 ? ['no handled events found in stripe-webhook/index.ts'] : [];
  for (const doc of EVENT_DOCS) {
    const text = readOptional(path.join(rootDir, doc));
    for (const scope of ['account', 'connect'] as const) {
      const block = new RegExp(
        `<!-- stripe-events:${scope} -->([\\s\\S]*?)<!-- /stripe-events -->`
      ).exec(text)?.[1];
      const listed = [...(block ?? '').matchAll(/`([^`]+)`/g)].map(match => match[1] ?? '');
      const expected = handled.filter(
        event => CONNECT_EVENTS.includes(event) === (scope === 'connect')
      );
      const missing = expected.filter(event => !listed.includes(event));
      const extra = listed.filter(event => !expected.includes(event));
      if (missing.length > 0)
        problems.push(`${doc} ${scope} list is missing ${missing.join(', ')}`);
      if (extra.length > 0) {
        problems.push(`${doc} ${scope} list has unhandled ${extra.join(', ')}`);
      }
    }
  }

  return {
    key: 'webhook_event_docs',
    status: problems.length === 0 ? 'ok' : 'fail',
    detail:
      problems.length === 0 ? 'both docs list every handled webhook event' : problems.join('; '),
  };
}

function readOptional(filePath: string): string {
  return existsSync(filePath) ? readFileSync(filePath, 'utf8') : '';
}

function readTextCorpus(dir: string): string {
  if (!existsSync(dir)) return '';

  return readdirSync(dir)
    .flatMap(entry => {
      const fullPath = path.join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        return readTextCorpus(fullPath);
      }
      if (!fullPath.endsWith('.sql') && !fullPath.endsWith('.ts')) {
        return [];
      }
      return readFileSync(fullPath, 'utf8');
    })
    .join('\n');
}

function missingTokens(text: string, tokens: readonly string[]): string[] {
  return tokens.filter(token => !text.includes(token));
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    allowBlocked: false,
    rootDir: process.cwd(),
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];

    if (arg === '--allow-blocked') {
      options.allowBlocked = true;
      continue;
    }

    if (arg === '--root') {
      options.rootDir = path.resolve(requireValue(argv, index, arg));
      index += 1;
      continue;
    }

    throw new Error(`Unknown argument: ${arg}`);
  }

  return options;
}

function requireValue(argv: string[], index: number, flag: string): string {
  const value = argv[index + 1];
  if (!value) {
    throw new Error(`${flag} requires a value`);
  }
  return value;
}

function formatChecks(checks: Phase3Check[]): string {
  return checks.map(check => `${check.status.padEnd(4)} ${check.key}: ${check.detail}`).join('\n');
}

export function runCli(argv: string[]): number {
  const options = parseArgs(argv);
  const checks = buildPhase3Checks(options.rootDir);
  const hasFailure = checks.some(check => check.status === 'fail');

  console.log('Go Live Phase 3 Stripe cutover preflight');
  console.log(formatChecks(checks));
  console.log('');
  console.log('Read-only database checklist: scripts/go-live/phase-3-stripe-cutover.sql');
  console.log('No live Stripe, secret, DB write, or payment action was run.');

  return hasFailure && !options.allowBlocked ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = runCli(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
