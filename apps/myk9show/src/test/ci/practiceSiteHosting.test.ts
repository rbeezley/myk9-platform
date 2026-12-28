import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8');

describe('practice site hosting (MYK9-3709)', () => {
  // A response header, not a meta tag: crawlers asking for /shows/:id are served by
  // api/og-show, which never sees index.html.
  it('keeps every response from the practice host out of search', () => {
    const { headers } = JSON.parse(read('vercel.json')) as {
      headers: { source: string; has?: unknown; headers: unknown }[];
    };

    expect(headers.filter(rule => JSON.stringify(rule).includes('X-Robots-Tag'))).toEqual([
      {
        source: '/(.*)',
        has: [{ type: 'host', value: 'dev.myk9show.com' }],
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
    ]);
  });

  it('keeps the guest landing navigation below the banner', () => {
    expect(read('src/components/landing/lifecycle/heartland.css')).toContain(
      '--inset: var(--practice-banner-height, 0px);'
    );
  });
});
