/**
 * MYK9-971: serve the app's edge functions on the isolated Playwright Regression target.
 *
 * `supabase start` runs from the repository root, so its edge runtime serves `supabase/functions`.
 * The myK9Show functions the waitlist journey needs (cron-waitlist-expiration,
 * decline-waitlist-offer, withdraw-waitlist-offer, the Stripe functions) live only in
 * `apps/myk9show/supabase/functions`. The two trees share no function name, and their `_shared`
 * folders share only byte-identical files, so a union of the two is exactly what production runs.
 *
 * The union is staged INTO THE CI CHECKOUT before `supabase start`, never committed: the runner is
 * thrown away afterwards. Anything that would make the union lossy (a function in both trees, or a
 * `_shared` file that differs) aborts instead of choosing a side.
 *
 * Production deploys every function with `--no-verify-jwt` (each one authenticates its own caller),
 * but the local gateway verifies JWTs unless `config.toml` says otherwise. Without the same setting
 * here, the cron's `Bearer <CRON_SECRET>` is rejected as an invalid JWT before the function runs.
 */
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';

export const ROOT_FUNCTIONS_DIR = 'supabase/functions';
export const APP_FUNCTIONS_DIR = 'apps/myk9show/supabase/functions';
export const SUPABASE_CONFIG_FILE = 'supabase/config.toml';
const SHARED_DIR = '_shared';

/**
 * Test-only secrets for the local edge runtime. `STRIPE_SECRET_KEY` here is the fallback dummy: a
 * run with no Stripe test-mode key (a PR run, a fork, a laptop) serves the functions with it, and
 * the journey's paid leg skips. When the workflow supplies `STRIPE_TEST_SECRET_KEY` (a Stripe
 * sandbox `sk_test_` key), `isolatedFunctionSecrets` swaps it in so the paid leg (MYK9-971) reaches
 * real test-mode Stripe; any other non-empty value refuses to stage. The key never lands in this
 * file, the repository or a log: only in the runner's throwaway `functions/.env`.
 *
 * The webhook secrets stay local dummies: Stripe cannot reach the runner, so the spec delivers the
 * real `checkout.session.completed` event to the local `stripe-webhook` signed with this one.
 */
export const ISOLATED_FUNCTION_SECRETS = {
  CRON_SECRET: 'isolated-e2e-cron-secret',
  PUSH_WEBHOOK_SECRET: 'isolated-e2e-push-webhook-secret',
  STRIPE_SECRET_KEY: 'sk_test_isolated_e2e_no_stripe_key',
  STRIPE_WEBHOOK_SECRET: 'whsec_isolated_e2e_local_only',
  STRIPE_CONNECT_WEBHOOK_SECRET: 'whsec_isolated_e2e_connect_local_only',
  SENTRY_ENVIRONMENT: 'isolated-e2e',
  // MYK9-2779: every email goes to the local Resend stub below, never to Resend. Without a key
  // the senders record `email_not_configured`, and the payment-link receipt then answers 5xx by
  // design, so the wait-list paid claim could never settle here. `kong` is the gateway's name
  // inside the stack's Docker network (the edge runtime's own SUPABASE_URL is http://kong:8000).
  RESEND_API_KEY: 're_isolated_e2e_stub_only',
  RESEND_EMAILS_URL: 'http://kong:8000/functions/v1/isolated-e2e-resend-stub/emails',
} as const;

/** The stub's function name; staged only on the throwaway isolated stack, never committed. */
export const RESEND_STUB_FUNCTION = 'isolated-e2e-resend-stub';

/**
 * MYK9-2779: answers the two Resend calls the functions make, in Resend's shapes: `POST /emails`
 * with `{ id }`, `POST /emails/batch` with `{ data: [{ id }] }`, one id per message. It checks the
 * bearer key, and that each message is one Resend would accept (a `from`, at least one non-empty
 * `to`, a `subject`, and an `html` or `text` body; a batch of 1 to 100 of them), answering 401 or
 * 422 otherwise as Resend does. So a sender that drops its key, recipient or content still fails
 * here, and a stamped receipt still means a sendable message. It sends nothing.
 */
export const RESEND_STUB_SOURCE = `// Staged by scripts/qa/isolated-e2e-functions.ts (MYK9-2779). Test-only; never deployed.
const filled = value => typeof value === 'string' && value.trim() !== '';
const sendable = message =>
  message !== null &&
  typeof message === 'object' &&
  filled(message.from) &&
  (filled(message.to) ||
    (Array.isArray(message.to) && message.to.length > 0 && message.to.every(filled))) &&
  filled(message.subject) &&
  (filled(message.html) || filled(message.text));
const invalid = () =>
  Response.json({ name: 'validation_error', message: 'unsendable message' }, { status: 422 });

Deno.serve(async req => {
  if (req.method !== 'POST') return Response.json({ message: 'method not allowed' }, { status: 405 });
  if (req.headers.get('Authorization') !== \`Bearer \${Deno.env.get('RESEND_API_KEY')}\`) {
    return Response.json({ message: 'invalid api key' }, { status: 401 });
  }
  const path = new URL(req.url).pathname;
  const body = await req.json().catch(() => null);
  if (path.endsWith('/emails/batch')) {
    if (!Array.isArray(body) || body.length === 0 || body.length > 100 || !body.every(sendable)) {
      return invalid();
    }
    return Response.json({ data: body.map(() => ({ id: crypto.randomUUID() })) });
  }
  if (path.endsWith('/emails')) {
    return sendable(body) ? Response.json({ id: crypto.randomUUID() }) : invalid();
  }
  return Response.json({ message: 'not found' }, { status: 404 });
});
`;

const STRIPE_TEST_KEY_PREFIX = 'sk_test_';

/**
 * The Stripe key the local functions get: `STRIPE_TEST_SECRET_KEY` when it is a test-mode secret
 * key, the dummy when it is unset or blank. Anything else (a live key, a restricted key, a typo)
 * throws, and the message never repeats the value.
 */
export function resolveIsolatedStripeSecretKey(env: NodeJS.ProcessEnv): string {
  const key = env.STRIPE_TEST_SECRET_KEY?.trim();
  if (!key) return ISOLATED_FUNCTION_SECRETS.STRIPE_SECRET_KEY;
  if (!key.startsWith(STRIPE_TEST_KEY_PREFIX)) {
    throw new Error(
      `STRIPE_TEST_SECRET_KEY must be a Stripe test-mode secret key (${STRIPE_TEST_KEY_PREFIX}...); ` +
        'refusing to serve the isolated target with any other key.'
    );
  }
  return key;
}

export function isolatedFunctionSecrets(env: NodeJS.ProcessEnv): Record<string, string> {
  return { ...ISOLATED_FUNCTION_SECRETS, STRIPE_SECRET_KEY: resolveIsolatedStripeSecretKey(env) };
}

export interface FunctionStagingPlan {
  /** Whole function directories copied from the app tree. */
  functionDirs: string[];
  /** `_shared` files (relative to `_shared`) copied because the root tree lacks them. */
  sharedFiles: string[];
}

function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) walk(path);
      else out.push(relative(dir, path));
    }
  };
  walk(dir);
  return out.sort();
}

function listDirs(dir: string): string[] {
  return readdirSync(dir)
    .filter(name => statSync(join(dir, name)).isDirectory())
    .sort();
}

/** What staging would copy, or a thrown error naming every collision that would lose code. */
export function planAppFunctionStaging(repoRoot: string): FunctionStagingPlan {
  const rootDir = join(repoRoot, ROOT_FUNCTIONS_DIR);
  const appDir = join(repoRoot, APP_FUNCTIONS_DIR);
  const rootFunctions = new Set(listDirs(rootDir));
  const collisions: string[] = [];
  const functionDirs: string[] = [];

  for (const name of listDirs(appDir)) {
    if (name === SHARED_DIR) continue;
    if (rootFunctions.has(name)) collisions.push(`function ${name} exists in both trees`);
    else functionDirs.push(name);
  }

  const sharedFiles: string[] = [];
  const rootShared = join(rootDir, SHARED_DIR);
  const appShared = join(appDir, SHARED_DIR);
  for (const file of listFiles(appShared)) {
    const target = join(rootShared, file);
    if (!existsSync(target)) sharedFiles.push(file);
    else if (!readFileSync(target).equals(readFileSync(join(appShared, file)))) {
      collisions.push(`_shared/${file} differs between the trees`);
    }
  }

  if (collisions.length > 0) {
    throw new Error(
      `Cannot serve the app's edge functions beside the root ones without losing code:\n  ${collisions.join('\n  ')}`
    );
  }
  return { functionDirs, sharedFiles };
}

/** `[functions.<name>] verify_jwt = false` for each function the config does not already declare. */
export function noVerifyJwtConfig(existingConfig: string, functionNames: string[]): string {
  return functionNames
    .filter(name => !existingConfig.includes(`[functions.${name}]`))
    .map(name => `\n[functions.${name}]\nverify_jwt = false\n`)
    .join('');
}

/**
 * MYK9-1467: keep each edge function's worker alive between requests, as production does.
 *
 * The CLI's default `oneshot` policy (built for hot reload) boots a fresh worker for EVERY request:
 * about 2 s per call on a laptop and more on a CI runner, so a page's function call could miss the
 * route sweep's 5 s settle window. Throwaway CI stacks never need hot reload. The checked-in
 * config keeps the default, so local development still reloads on save.
 */
export function perWorkerEdgeRuntimeConfig(existingConfig: string): string {
  const section = /^\[edge_runtime\]\s*(#.*)?$/m;
  if (!section.test(existingConfig)) {
    return `${existingConfig.replace(/\n*$/, '\n')}\n[edge_runtime]\npolicy = "per_worker"\n`;
  }
  const lines = existingConfig.split('\n');
  const start = lines.findIndex(line => section.test(line));
  let end = lines.findIndex((line, i) => i > start && /^\[/.test(line));
  if (end === -1) end = lines.length;
  const policyAt = lines.findIndex(
    (line, i) => i > start && i < end && /^\s*policy\s*=/.test(line)
  );
  if (policyAt === -1) lines.splice(start + 1, 0, 'policy = "per_worker"');
  else lines[policyAt] = 'policy = "per_worker"';
  return lines.join('\n');
}

export function functionSecretsEnvFile(env: NodeJS.ProcessEnv = {}): string {
  return `${Object.entries(isolatedFunctionSecrets(env))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n')}\n`;
}

/**
 * Copies the app's functions into the root tree, adds the Resend stub, writes the test-only
 * `functions/.env`, and turns
 * off gateway JWT verification for every served function, as production's deploy does.
 * Refuses outside CI unless explicitly allowed, because it writes into the checkout.
 */
export function stageAppEdgeFunctions(
  repoRoot: string,
  env: NodeJS.ProcessEnv
): FunctionStagingPlan {
  if (env.CI !== 'true' && env.MYK9_ISOLATED_E2E_ALLOW_FUNCTION_STAGING !== 'true') {
    throw new Error(
      'Staging edge functions writes into the checkout; it runs in CI only. Set ' +
        'MYK9_ISOLATED_E2E_ALLOW_FUNCTION_STAGING=true to run it in a throwaway clone.'
    );
  }
  // Resolved first: a non-test Stripe key refuses before anything is copied.
  const secretsFile = functionSecretsEnvFile(env);
  const plan = planAppFunctionStaging(repoRoot);
  const rootDir = join(repoRoot, ROOT_FUNCTIONS_DIR);
  const appDir = join(repoRoot, APP_FUNCTIONS_DIR);
  if ([rootDir, appDir].some(dir => existsSync(join(dir, RESEND_STUB_FUNCTION)))) {
    throw new Error(
      `A real function is named ${RESEND_STUB_FUNCTION}; refusing to stage the stub.`
    );
  }
  for (const name of plan.functionDirs) {
    cpSync(join(appDir, name), join(rootDir, name), {
      recursive: true,
      force: false,
      errorOnExist: true,
    });
  }
  for (const file of plan.sharedFiles) {
    cpSync(join(appDir, SHARED_DIR, file), join(rootDir, SHARED_DIR, file), {
      force: false,
      errorOnExist: true,
    });
  }
  mkdirSync(join(rootDir, RESEND_STUB_FUNCTION));
  writeFileSync(join(rootDir, RESEND_STUB_FUNCTION, 'index.ts'), RESEND_STUB_SOURCE, 'utf8');
  writeFileSync(join(rootDir, '.env'), secretsFile, 'utf8');
  const configPath = join(repoRoot, SUPABASE_CONFIG_FILE);
  const served = listDirs(rootDir).filter(name => name !== SHARED_DIR);
  appendFileSync(configPath, noVerifyJwtConfig(readFileSync(configPath, 'utf8'), served), 'utf8');
  writeFileSync(configPath, perWorkerEdgeRuntimeConfig(readFileSync(configPath, 'utf8')), 'utf8');
  return plan;
}
