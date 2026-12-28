/**
 * Deploy practice site's guard (MYK9-3710). The practice site must never talk to
 * the production database or take real money, so the workflow runs this twice:
 *
 *   node --experimental-strip-types scripts/qa/practice-deploy-guard.ts env <pulled-env-file>
 *     checks the development values, then removes every VITE_ line Vercel
 *     pulled so only those values can reach the build.
 *   node --experimental-strip-types scripts/qa/practice-deploy-guard.ts output <dir>
 *     checks the built files, which is what testers would actually run.
 *
 * Exit 0 = clean, 1 = refused. Never prints a key.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PRODUCTION_REF = 'sojmvhhwsjxmfistvzbe';

const PRACTICE_URL = 'https://dev.myk9show.com';
const BANNER_TEXT = 'The shows here are made up and no card is charged.';

const JWT = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const LIVE_STRIPE = /\b(?:pk|sk|rk)_live_[A-Za-z0-9]+/;
const SECRET_KEY = /\bsb_secret_[A-Za-z0-9_-]{8,}/;
const TEXT_FILE = /\.(?:js|cjs|mjs|html|json|css|txt|webmanifest)$/;
const PROJECT_HOST = /\b([a-z0-9]{20})\.supabase\.co/g;
// index.html hints at the production host by name; a hint fetches nothing.
const RESOURCE_HINT = /<link\s[^>]*rel="(?:dns-prefetch|preconnect)"[^>]*>/g;

function claimsOf(token: string): { ref?: unknown; role?: unknown } | null {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Why a token found in a built file may not ship, or null. Non-Supabase tokens pass. */
function builtTokenProblem(token: string, ref: string): string | null {
  const claims = claimsOf(token);
  if (claims?.role === 'service_role') return 'a service_role key';
  if (claims?.ref !== undefined && claims.ref !== ref) return 'a key for another Supabase project';
  return null;
}

export function checkPracticeEnv(env: Record<string, string | undefined>): string[] {
  const ref = env.PRACTICE_SUPABASE_REF;
  if (!ref) return ['PRACTICE_SUPABASE_REF is not set.'];
  if (ref === PRODUCTION_REF) return ['PRACTICE_SUPABASE_REF is the production project.'];

  const errors: string[] = [];
  if (env.VITE_SUPABASE_URL !== `https://${ref}.supabase.co`) {
    errors.push('VITE_SUPABASE_URL is not the development project.');
  }
  // Whether it is this project's key at all is asked of the project: checkPracticeServices.
  const key = env.VITE_SUPABASE_ANON_KEY ?? '';
  if (!key) errors.push('VITE_SUPABASE_ANON_KEY is not set.');
  else if (SECRET_KEY.test(key) || builtTokenProblem(key, ref) === 'a service_role key') {
    errors.push('VITE_SUPABASE_ANON_KEY is a secret key, not a browser key.');
  }
  if (!/^(?:sk|rk)_test_/.test(env.STRIPE_TEST_SECRET_KEY ?? '')) {
    errors.push('STRIPE_TEST_SECRET_KEY is not a Stripe test key.');
  }
  if (env.VITE_SITE_ENV !== 'practice') errors.push('VITE_SITE_ENV is not "practice".');
  if (env.VITE_PUBLIC_URL !== PRACTICE_URL) errors.push(`VITE_PUBLIC_URL is not ${PRACTICE_URL}.`);
  // Unset, the app falls back to the live price, which test keys cannot charge.
  if (!env.VITE_STRIPE_PRICE_MONTHLY) errors.push('VITE_STRIPE_PRICE_MONTHLY is not set.');
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith('VITE_') && value && LIVE_STRIPE.test(value)) {
      errors.push(`${name} is a live Stripe key.`);
    }
  }
  return errors;
}

/**
 * A key or a price id does not say where it belongs, so ask: the development
 * project must accept the browser key, and Stripe's test mode must know each price.
 * Run only after checkPracticeEnv passes, which fixes where the key is sent.
 */
export async function checkPracticeServices(
  env: Record<string, string | undefined>,
  fetchImpl: typeof fetch = fetch
): Promise<string[]> {
  const errors: string[] = [];
  const ask = async (url: string, headers: Record<string, string>) => {
    try {
      const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) });
      return response.ok ? ((await response.json()) as { livemode?: unknown }) : null;
    } catch {
      return null;
    }
  };

  const settings = await ask(`${env.VITE_SUPABASE_URL}/auth/v1/settings`, {
    apikey: env.VITE_SUPABASE_ANON_KEY ?? '',
  });
  if (!settings) errors.push('The development project did not accept VITE_SUPABASE_ANON_KEY.');

  for (const name of ['VITE_STRIPE_PRICE_MONTHLY', 'VITE_STRIPE_PRICE_ANNUAL']) {
    const id = env[name];
    if (!id) continue;
    const price = await ask(`https://api.stripe.com/v1/prices/${encodeURIComponent(id)}`, {
      Authorization: `Bearer ${env.STRIPE_TEST_SECRET_KEY}`,
    });
    if (price?.livemode !== false) errors.push(`${name} is not a Stripe test-mode price.`);
  }
  return errors;
}

export function stripBundledKeys(content: string): string {
  return content
    .split('\n')
    .filter(line => !/^\s*(?:export\s+)?VITE_/.test(line))
    .join('\n');
}

/** The host rule from apps/myk9show/vercel.json, as `vercel build` wrote it. */
function hidesPracticeHost(outputDir: string): boolean {
  const { routes = [] } = JSON.parse(readFileSync(join(outputDir, 'config.json'), 'utf8')) as {
    routes?: { has?: unknown; headers?: Record<string, string> }[];
  };
  return routes.some(
    route =>
      route.headers?.['X-Robots-Tag']?.includes('noindex') &&
      JSON.stringify(route.has ?? '')
        .replaceAll('\\', '')
        .includes('dev.myk9show.com')
  );
}

/** Checks a `.vercel/output` directory: the static site and the server functions. */
export function checkBuildOutput(outputDir: string, ref: string): string[] {
  const errors = new Set<string>();
  let talksToDevelopment = false;
  let showsBanner = false;
  for (const entry of readdirSync(outputDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TEXT_FILE.test(entry.name)) continue;
    let content = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    if (entry.name.endsWith('.html')) content = content.replace(RESOURCE_HINT, '');
    showsBanner ||= content.includes(BANNER_TEXT);
    if (LIVE_STRIPE.test(content)) errors.add(`${entry.name} contains a live Stripe key.`);
    if (SECRET_KEY.test(content)) errors.add(`${entry.name} contains a secret key.`);
    for (const [, host] of content.matchAll(PROJECT_HOST)) {
      if (host === ref) talksToDevelopment = true;
      else errors.add(`${entry.name} points at another Supabase project.`);
    }
    for (const [token] of content.matchAll(JWT)) {
      const problem = builtTokenProblem(token, ref);
      if (problem) errors.add(`${entry.name} contains ${problem}.`);
    }
  }
  if (!talksToDevelopment) errors.add('No built file points at the development project.');
  if (!showsBanner) errors.add('This commit has no practice-site banner.');
  if (!hidesPracticeHost(outputDir)) errors.add('This commit does not hide the site from search.');
  return [...errors];
}

async function main([mode, path]: string[]): Promise<number> {
  if (!path || (mode !== 'env' && mode !== 'output')) {
    console.error('usage: practice-deploy-guard.ts env <file> | output <dir>');
    return 1;
  }
  let errors: string[];
  if (mode === 'output') {
    errors = checkBuildOutput(path, process.env.PRACTICE_SUPABASE_REF ?? '');
  } else {
    errors = checkPracticeEnv(process.env);
    if (!errors.length) errors = await checkPracticeServices(process.env);
  }
  for (const error of errors) console.error(`Refused: ${error}`);
  if (errors.length) return 1;
  if (mode === 'env') writeFileSync(path, stripBundledKeys(readFileSync(path, 'utf8')));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2)));
}
