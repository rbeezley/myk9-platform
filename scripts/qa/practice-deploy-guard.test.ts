import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  PRODUCTION_REF,
  checkBuildOutput,
  checkPracticeEnv,
  checkPracticeServices,
  stripBundledKeys,
} from './practice-deploy-guard';

const DEV_REF = 'abcdefghijklmnopqrst';
const PRODUCTION_URL = `https://${PRODUCTION_REF}.supabase.co`;
const BANNER = 'The shows here are made up and no card is charged.';
const jwt = (payload: Record<string, unknown>) =>
  [{ alg: 'HS256', typ: 'JWT' }, payload]
    .map(part => Buffer.from(JSON.stringify(part)).toString('base64url'))
    .join('.') + '.c2lnbmF0dXJl';
const env = (overrides: Record<string, string | undefined> = {}) => ({
  PRACTICE_SUPABASE_REF: DEV_REF,
  VITE_SUPABASE_URL: `https://${DEV_REF}.supabase.co`,
  VITE_SUPABASE_ANON_KEY: jwt({ ref: DEV_REF, role: 'anon' }),
  VITE_SITE_ENV: 'practice',
  VITE_PUBLIC_URL: 'https://dev.myk9show.com',
  VITE_STRIPE_PRICE_MONTHLY: 'price_test',
  STRIPE_TEST_SECRET_KEY: ['sk', 'test', 'x'].join('_'),
  ...overrides,
});

const noindexRoute = {
  src: '^(?:/(.*))$',
  has: [{ type: 'host', value: 'dev.myk9show.com' }],
  headers: { 'X-Robots-Tag': 'noindex, nofollow' },
};
const HINTS = `<link rel="dns-prefetch" href="${PRODUCTION_URL}" />
<link rel="preconnect" href="${PRODUCTION_URL}" crossorigin />`;

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A `.vercel/output` directory. */
const built = ({
  bundle = '',
  html = HINTS,
  server = '',
  routes = [noindexRoute] as unknown[],
}) => {
  const dir = mkdtempSync(join(tmpdir(), 'practice-build-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'static', 'assets'), { recursive: true });
  mkdirSync(join(dir, 'functions', 'api', 'og-show.func'), { recursive: true });
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ version: 3, routes }));
  writeFileSync(join(dir, 'static', 'index.html'), html);
  writeFileSync(join(dir, 'static', 'assets', 'index.js'), bundle);
  writeFileSync(join(dir, 'functions', 'api', 'og-show.func', 'og-show.js'), server);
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
        VITE_SUPABASE_URL: PRODUCTION_URL,
        VITE_SUPABASE_ANON_KEY: jwt({ ref: PRODUCTION_REF, role: 'anon' }),
      },
    ],
    ['a production URL', { VITE_SUPABASE_URL: PRODUCTION_URL }],
    ['no URL', { VITE_SUPABASE_URL: undefined }],
    ['a service key', { VITE_SUPABASE_ANON_KEY: jwt({ ref: DEV_REF, role: 'service_role' }) }],
    ['a secret key', { VITE_SUPABASE_ANON_KEY: ['sb', 'secret', 'abcdefgh'].join('_') }],
    ['no key', { VITE_SUPABASE_ANON_KEY: undefined }],
    ['no Stripe test key', { STRIPE_TEST_SECRET_KEY: undefined }],
    ['a live Stripe secret', { STRIPE_TEST_SECRET_KEY: ['sk', 'live', 'x'].join('_') }],
    ['no practice flag', { VITE_SITE_ENV: undefined }],
    ['no sandbox price', { VITE_STRIPE_PRICE_MONTHLY: undefined }],
    ['links that leave the practice site', { VITE_PUBLIC_URL: 'https://myk9show.com' }],
    ['a live Stripe key', { VITE_STRIPE_PUBLISHABLE_KEY: 'pk_live_abc123' }], // gitleaks:allow
  ])('refuses %s', (_name, overrides) => {
    expect(checkPracticeEnv(env(overrides))).not.toEqual([]);
  });

  it('never prints a key', () => {
    const key = jwt({ ref: PRODUCTION_REF, role: 'anon' });
    expect(checkPracticeEnv(env({ VITE_SUPABASE_ANON_KEY: key })).join(' ')).not.toContain(key);
  });
});

/** The development project and Stripe test mode, as the guard sees them over the network. */
const services =
  ({ keyAccepted = true, prices = { price_test: false } as Record<string, boolean> }) =>
  async (url: string | URL | Request) => {
    const address = String(url);
    if (address === `https://${DEV_REF}.supabase.co/auth/v1/settings`) {
      return new Response('{}', { status: keyAccepted ? 200 : 401 });
    }
    const id = address.split('https://api.stripe.com/v1/prices/')[1] ?? '';
    return id in prices
      ? Response.json({ livemode: prices[id] })
      : new Response('{}', { status: 404 });
  };

describe('checkPracticeServices', () => {
  it('accepts a key the project accepts and test-mode prices', async () => {
    expect(await checkPracticeServices(env(), services({}))).toEqual([]);
  });

  it('shows each credential to its own service and no other', async () => {
    const answer = services({});
    const sent: [string, unknown][] = [];
    await checkPracticeServices(env(), async (url, init) => {
      sent.push([String(url), init?.headers]);
      return answer(url);
    });

    expect(sent).toEqual([
      [`https://${DEV_REF}.supabase.co/auth/v1/settings`, { apikey: env().VITE_SUPABASE_ANON_KEY }],
      [
        'https://api.stripe.com/v1/prices/price_test',
        { Authorization: `Bearer ${env().STRIPE_TEST_SECRET_KEY}` },
      ],
    ]);
  });

  it.each([
    ['a key the development project does not accept', env(), services({ keyAccepted: false })],
    ['a live price', env(), services({ prices: { price_test: true } })],
    ['a price test mode does not know', env(), services({ prices: {} })],
    [
      'a live annual price',
      env({ VITE_STRIPE_PRICE_ANNUAL: 'price_year' }),
      services({ prices: { price_test: false, price_year: true } }),
    ],
    [
      'a service it cannot reach',
      env(),
      async () => {
        throw new Error('offline');
      },
    ],
  ])('refuses %s', async (_name, settings, fetchImpl) => {
    expect(await checkPracticeServices(settings, fetchImpl)).not.toEqual([]);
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
  const good = `const u="https://${DEV_REF}.supabase.co",k="${jwt({ ref: DEV_REF, role: 'anon' })}",b="${BANNER}"`;

  it('accepts a build that talks to the development project', () => {
    expect(checkBuildOutput(built({ bundle: good }), DEV_REF)).toEqual([]);
  });

  it.each([
    ['no development URL', { bundle: BANNER }],
    ['a production address beside it', { bundle: `${good};fetch("${PRODUCTION_URL}/rest/v1")` }],
    ['a production address in a server function', { bundle: good, server: PRODUCTION_URL }],
    [
      'a production address outside the hints',
      { bundle: good, html: `<a href="${PRODUCTION_URL}">` },
    ],
    ['a production key', { bundle: `${good};"${jwt({ ref: PRODUCTION_REF, role: 'anon' })}"` }],
    ['a service key', { bundle: `${good};"${jwt({ ref: DEV_REF, role: 'service_role' })}"` }],
    ['a secret key', { bundle: `${good};"sb_secret_abcdefgh12345678"` }], // gitleaks:allow
    ['a live Stripe key', { bundle: `${good};"pk_live_51Habcdefgh"` }], // gitleaks:allow
    ['a commit without the banner', { bundle: good.replace(BANNER, '') }],
    ['a commit without the noindex header', { bundle: good, routes: [] }],
  ])('refuses %s', (_name, output) => {
    expect(checkBuildOutput(built(output), DEV_REF)).not.toEqual([]);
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

  it('gives the server functions the development settings too', () => {
    for (const name of ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_PUBLIC_URL']) {
      expect(workflow).toContain(`--env ${name}="$${name}"`);
    }
  });

  it('checks the settings before building and the build before publishing', () => {
    const order = [
      'practice-deploy-guard.ts" env',
      '" build ',
      'practice-deploy-guard.ts" output .vercel/output\n',
      'deploy --prebuilt',
      'alias set',
    ].map(step => workflow.indexOf(step));

    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});
