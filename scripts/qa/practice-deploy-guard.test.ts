import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PRODUCTION_REF,
  checkBuildOutput,
  checkPracticeEnv,
  stripBundledKeys,
} from './practice-deploy-guard';

const DEV_REF = 'abcdefghijklmnopqrst';
const jwt = (payload: Record<string, unknown>) =>
  [{ alg: 'HS256', typ: 'JWT' }, payload]
    .map(part => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.') + '.c2lnbmF0dXJl';
const env = (overrides: Record<string, string | undefined> = {}) => ({
  PRACTICE_SUPABASE_REF: DEV_REF,
  VITE_SUPABASE_URL: `https://${DEV_REF}.supabase.co`,
  VITE_SUPABASE_ANON_KEY: jwt({ ref: DEV_REF, role: 'anon' }),
  VITE_SITE_ENV: 'practice',
  ...overrides,
});

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
const built = (bundle: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'practice-build-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'assets', 'index.js'), bundle);
  return dir;
};

describe('checkPracticeEnv', () => {
  it('accepts the development project', () => {
    expect(checkPracticeEnv(env())).toEqual([]);
  });

  it.each([
    ['no development ref', { PRACTICE_SUPABASE_REF: undefined }],
    [
      'the production project',
      {
        PRACTICE_SUPABASE_REF: PRODUCTION_REF,
        VITE_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co`,
        VITE_SUPABASE_ANON_KEY: jwt({ ref: PRODUCTION_REF, role: 'anon' }),
      },
    ],
    ['a production URL', { VITE_SUPABASE_URL: `https://${PRODUCTION_REF}.supabase.co` }],
    ['no URL', { VITE_SUPABASE_URL: undefined }],
    ['a production key', { VITE_SUPABASE_ANON_KEY: jwt({ ref: PRODUCTION_REF, role: 'anon' }) }],
    ['a service key', { VITE_SUPABASE_ANON_KEY: jwt({ ref: DEV_REF, role: 'service_role' }) }],
    ['no key', { VITE_SUPABASE_ANON_KEY: undefined }],
    ['no practice flag', { VITE_SITE_ENV: undefined }],
    ['a live Stripe key', { VITE_STRIPE_PUBLISHABLE_KEY: 'pk_live_abc123' }],
  ])('refuses %s', (_name, overrides) => {
    expect(checkPracticeEnv(env(overrides))).not.toEqual([]);
  });

  it('never prints a key', () => {
    const key = jwt({ ref: PRODUCTION_REF, role: 'anon' });
    expect(checkPracticeEnv(env({ VITE_SUPABASE_ANON_KEY: key })).join(' ')).not.toContain(key);
  });
});

describe('stripBundledKeys', () => {
  it('drops every pulled VITE_ value so only the development values reach the build', () => {
    expect(stripBundledKeys('VITE_SUPABASE_URL="x"\nexport VITE_A=1\nVERCEL_ENV="preview"\n')).toBe(
      'VERCEL_ENV="preview"\n'
    );
  });
});

describe('checkBuildOutput', () => {
  const good = `const u="https://${DEV_REF}.supabase.co",k="${jwt({ ref: DEV_REF, role: 'anon' })}"`;

  it('accepts a build that talks to the development project', () => {
    expect(checkBuildOutput(built(good), DEV_REF)).toEqual([]);
  });

  it.each([
    ['no development URL', 'const u=""'],
    ['a production key', `${good};"${jwt({ ref: PRODUCTION_REF, role: 'anon' })}"`],
    ['a service key', `${good};"${jwt({ ref: DEV_REF, role: 'service_role' })}"`],
    ['a secret key', `${good};"sb_secret_abcdefgh12345678"`],
    ['a live Stripe key', `${good};"pk_live_51Habcdefgh"`],
  ])('refuses %s', (_name, bundle) => {
    expect(checkBuildOutput(built(bundle), DEV_REF)).not.toEqual([]);
  });
});

describe('the practice deploy workflow', () => {
  const workflow = readFileSync(
    resolve(import.meta.dirname, '../../.github/workflows/deploy-practice-site.yml'),
    'utf8'
  );

  it('cannot publish to production', () => {
    expect(workflow).not.toMatch(
      /--prod\b|environment=production|name: production|myk9show\.com\b(?<!dev\.myk9show\.com)/
    );
  });

  it('checks the settings before building and the build before publishing', () => {
    const order = [
      'practice-deploy-guard.ts" env',
      '" build ',
      'practice-deploy-guard.ts" output',
      'deploy --prebuilt',
      'alias set',
    ].map(step => workflow.indexOf(step));

    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
