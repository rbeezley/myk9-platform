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

const JWT = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const LIVE_STRIPE = /\b(?:pk|sk|rk)_live_[A-Za-z0-9]+/;
const SECRET_KEY = /\bsb_secret_[A-Za-z0-9_-]{8,}/;
const TEXT_FILE = /\.(?:js|mjs|html|json|css|txt|webmanifest)$/;

/** Why a Supabase JWT may not ship on the practice site, or null. Non-Supabase tokens pass. */
function jwtProblem(token: string, ref: string): string | null {
  let claims: { ref?: unknown; role?: unknown };
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (claims.role === 'service_role') return 'a service_role key';
  if (claims.ref !== undefined && claims.ref !== ref) return 'a key for another Supabase project';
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
  const key = env.VITE_SUPABASE_ANON_KEY;
  if (!key) errors.push('VITE_SUPABASE_ANON_KEY is not set.');
  else if (SECRET_KEY.test(key)) errors.push('VITE_SUPABASE_ANON_KEY is a secret key.');
  else {
    const problem = jwtProblem(key, ref);
    if (problem) errors.push(`VITE_SUPABASE_ANON_KEY is ${problem}.`);
  }
  if (env.VITE_SITE_ENV !== 'practice') errors.push('VITE_SITE_ENV is not "practice".');
  for (const [name, value] of Object.entries(env)) {
    if (name.startsWith('VITE_') && value && LIVE_STRIPE.test(value)) {
      errors.push(`${name} is a live Stripe key.`);
    }
  }
  return errors;
}

export function stripBundledKeys(content: string): string {
  return content
    .split('\n')
    .filter(line => !/^\s*(?:export\s+)?VITE_/.test(line))
    .join('\n');
}

export function checkBuildOutput(dir: string, ref: string): string[] {
  const errors = new Set<string>();
  let talksToDevelopment = false;
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TEXT_FILE.test(entry.name)) continue;
    const content = readFileSync(join(entry.parentPath, entry.name), 'utf8');
    talksToDevelopment ||= content.includes(`https://${ref}.supabase.co`);
    if (LIVE_STRIPE.test(content)) errors.add(`${entry.name} contains a live Stripe key.`);
    if (SECRET_KEY.test(content)) errors.add(`${entry.name} contains a secret key.`);
    for (const [token] of content.matchAll(JWT)) {
      const problem = jwtProblem(token, ref);
      if (problem) errors.add(`${entry.name} contains ${problem}.`);
    }
  }
  if (!talksToDevelopment) errors.add('No built file points at the development project.');
  return [...errors];
}

function main([mode, path]: string[]): number {
  if (!path || (mode !== 'env' && mode !== 'output')) {
    console.error('usage: practice-deploy-guard.ts env <file> | output <dir>');
    return 1;
  }
  const errors =
    mode === 'env'
      ? checkPracticeEnv(process.env)
      : checkBuildOutput(path, process.env.PRACTICE_SUPABASE_REF ?? '');
  for (const error of errors) console.error(`Refused: ${error}`);
  if (errors.length) return 1;
  if (mode === 'env') writeFileSync(path, stripBundledKeys(readFileSync(path, 'utf8')));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
