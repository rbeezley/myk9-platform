import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3774. Playwright treats each listed path as a filter and ignores one that matches nothing,
 * so a renamed spec, or one dropped from REGRESSION_SPECS, would leave the nightly green having
 * run less than it says.
 */
const appDir = resolve(__dirname, '../../..');
const read = (path: string) => readFileSync(resolve(appDir, path), 'utf8');

const script = read('../../scripts/qa/run-nightly-show-day.sh');
const listed = [...script.matchAll(/^ {2}(src\/test\/e2e\/\S+\.spec\.ts)$/gm)].map(m => m[1]!);
const config = read('playwright.ci.config.ts');
const regression = config.slice(
  config.indexOf('const REGRESSION_SPECS = ['),
  config.indexOf('const PR_SMOKE_SPECS = [')
);

describe('nightly show-day spec list', () => {
  it('holds the offline scoring, two-device sync and offline cold boot specs', () => {
    expect(listed).toEqual(
      expect.arrayContaining([
        'src/test/e2e/show/atShowOfflineScoring.spec.ts',
        'src/test/e2e/show/atShowMultiDeviceOfflineSync.spec.ts',
        'src/test/e2e/offline-cold-boot.spec.ts',
      ])
    );
  });

  it.each(listed)('%s exists and Playwright would discover it', spec => {
    expect(existsSync(resolve(appDir, spec))).toBe(true);
    expect(regression).toContain(`'**/${spec.replace('src/test/e2e/', '')}'`);
  });

  it('calls the sign-in expiry proof without its screen-text matrix', () => {
    const nightly = read('../../.github/workflows/nightly-show-day.yml');
    expect(nightly).toContain('uses: ./.github/workflows/show-day-verification.yml');
    expect(nightly).toContain("grep-invert: '@rendered-text'");
    expect(read('src/test/e2e/verification/showDayReliability.spec.ts')).toContain(
      "(MYK9-992) @rendered-text'"
    );
  });

  it('holds no repository secret while it installs and runs tests', () => {
    const nightly = read('../../.github/workflows/nightly-show-day.yml');
    const used = [...nightly.matchAll(/\$\{\{\s*secrets\.(\w+)/g)].map(m => m[1]);
    expect(used).toEqual(['GITHUB_TOKEN']);
    expect(nightly).not.toContain('secrets: inherit');
  });
});
