// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { corsHeaders, MYK9SHOW_ORIGINS, resolveCorsOrigin } from './cors';

const REPO_ROOT = fileURLToPath(new URL('../../../../../../', import.meta.url));
const APP_FUNCTIONS = join(REPO_ROOT, 'apps/myk9show/supabase/functions');
const ROOT_FUNCTIONS = join(REPO_ROOT, 'supabase/functions');

// Each edge-function tree deploys on its own, so each carries a copy of the helper. The copies
// must stay byte-identical so CORS origins and headers cannot drift (MYK9-2424).
const MIRRORED_SHARED_FILES = [
  'http/cors.ts',
  'stepUpReauth.ts',
  'resendEmail.ts',
  'exhibitorEmailDetails.ts',
];

describe('edge-function _shared copies', () => {
  it.each(MIRRORED_SHARED_FILES)('%s is byte-identical in both trees', file => {
    expect(readFileSync(join(APP_FUNCTIONS, '_shared', file), 'utf8')).toBe(
      readFileSync(join(ROOT_FUNCTIONS, '_shared', file), 'utf8')
    );
  });
});

describe('myK9Show functions use the shared CORS helper', () => {
  const functionIndexes = readdirSync(APP_FUNCTIONS, { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !entry.name.startsWith('_'))
    .map(entry => join(APP_FUNCTIONS, entry.name, 'index.ts'));

  it.each(functionIndexes)('%s carries no private origin list or CORS builder', path => {
    const source = readFileSync(path, 'utf8');
    expect(source).not.toMatch(/const ALLOWED_ORIGINS\b/);
    expect(source).not.toMatch(/function getCorsHeaders\b/);
    expect(source).not.toMatch(/'Access-Control-Allow-Origin'/);
  });
});

describe('CORS headers for myK9Show functions', () => {
  const preview = 'https://myk9-platform-myk9show-abc123.vercel.app';
  const requestFrom = (origin: string | null) =>
    new Request('https://example.test/fn', origin ? { headers: { origin } } : undefined);

  it.each(['http://127.0.0.1:5174', preview, 'https://myk9show.com'])(
    'reflects allowed origin %s',
    origin => {
      expect(
        corsHeaders(requestFrom(origin), MYK9SHOW_ORIGINS)['Access-Control-Allow-Origin']
      ).toBe(origin);
    }
  );

  it.each([null, 'https://evil.example', 'https://myk9-platform-myk9show.vercel.app.evil.example'])(
    'falls back to the production origin for %s',
    origin => {
      expect(
        corsHeaders(requestFrom(origin), MYK9SHOW_ORIGINS)['Access-Control-Allow-Origin']
      ).toBe(resolveCorsOrigin(null, MYK9SHOW_ORIGINS));
    }
  );

  it('answers with POST/OPTIONS and the default header list', () => {
    const headers = corsHeaders(requestFrom(null), MYK9SHOW_ORIGINS);
    expect(headers['Access-Control-Allow-Methods']).toBe('POST, OPTIONS');
    expect(headers['Access-Control-Allow-Headers']).toBe(
      'authorization, x-client-info, apikey, content-type'
    );
  });
});
