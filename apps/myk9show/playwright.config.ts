import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';
import { assertPlaywrightRunAllowed } from './src/test/productionFixtureGuard';
import { createHash } from 'node:crypto';

// Load .env.local first (gitignored, takes precedence), then fall back to .env.
// MYK9-1454: the shell's own environment, before .env files; the production opt-in is read from it.
const shellEnv = { ...process.env };
loadEnv({ path: '.env.local', override: false });
loadEnv({ path: '.env', override: false });

// `reuseExistingServer` is on outside CI, so a fixed default port means a local
// run silently tests whichever WORKTREE happens to own it — this machine keeps a
// dozen checked out at once. That has produced a wasted debugging round and a
// false code-review finding, both reading -8.3px off another tree's `main`.
// Derive the default from the working directory so each worktree gets its own
// port and can only ever reuse its OWN server. Explicit PLAYWRIGHT_BASE_URL /
// PLAYWRIGHT_PORT still win, and CI keeps 5173 since it starts a fresh server.
function worktreeDefaultPort(): string {
  if (process.env.CI) return '5173';
  const digest = createHash('sha1').update(process.cwd()).digest();
  // 4000 slots, not 600: with ~17 worktrees the birthday odds of ANY collision
  // are ~20% at 600 and ~3% at 4000. Odds alone are not enough for a guard whose
  // failure mode is silently testing another tree, which is why reuse is also
  // off below — a collision then fails loudly on --strictPort instead.
  return String(5200 + (digest.readUInt32BE(0) % 4000));
}

const defaultPort = worktreeDefaultPort();
const baseURL = process.env.PLAYWRIGHT_BASE_URL || `http://127.0.0.1:${defaultPort}`;
const parsedBaseURL = new URL(baseURL);
const webServerPort = Number(process.env.PLAYWRIGHT_PORT || parsedBaseURL.port || defaultPort);
const webServerHmrPort = Number(process.env.PLAYWRIGHT_HMR_PORT || webServerPort + 20000);
// MYK9-3582: `preview` serves the built dist/ instead of the dev server, which compiles each page
// on first visit and so reads as blank or unsettled on a cold runner. Nightly health sets it.
const appServerMode = process.env.PLAYWRIGHT_APP_SERVER === 'preview' ? 'preview' : 'dev';
// MYK9-1454: refuse to sign fixture accounts into production unless the run opts in. The config
// always starts its own app server (reuseExistingServer: false); the browser must point at it.
assertPlaywrightRunAllowed('playwright.config.ts', shellEnv, {
  kind: 'own',
  mode: appServerMode,
  browserUrl: baseURL,
  serverPort: webServerPort,
});

export default defineConfig({
  testDir: './src/test/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 1, // Add retry for flaky tests
  workers: process.env.CI ? 1 : 4, // Limit workers to prevent resource contention
  reporter: [
    ['list'],
    ['html', { open: 'never' }],
    // F10: must run AFTER the html reporter writes its report, so this is a
    // reporter listed LAST -- a globalTeardown runs before reporter.onEnd.
    ['./src/test/e2e/reporters/scrubSecretsReporter.ts'],
  ],
  // Output directory for test artifacts
  outputDir: 'test-results',
  // Snapshot settings for visual regression testing
  snapshotDir: './src/test/e2e/__snapshots__',
  snapshotPathTemplate: '{snapshotDir}/{testFilePath}/{projectName}/{arg}{ext}',
  expect: {
    // Visual comparison settings
    toHaveScreenshot: {
      maxDiffPixels: 100, // Allow small differences
      threshold: 0.2, // 20% pixel difference threshold
    },
  },
  use: {
    // Use 127.0.0.1 explicitly so we don't accidentally hit a different
    // worktree's vite that's bound to IPv6 ::1:5173 (macOS resolves
    // "localhost" to IPv6 first).
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    // Video recording for debugging failed tests
    video: 'on-first-retry',
    // Viewport settings
    viewport: { width: 1280, height: 720 },
    // Action timeout
    actionTimeout: 10000,
    // Navigation timeout
    navigationTimeout: 30000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
    // iOS Safari — the configuration most myK9Show users are actually on at a
    // show, and the one where IndexedDB, service workers and storage eviction
    // diverge most from Chromium. Offline-first depends on all three, so a
    // regression here is invisible to every chromium-only run.
    {
      name: 'mobile-safari',
      use: { ...devices['iPhone 13'] },
    },
    {
      name: 'tablet',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 768, height: 1024 },
      },
    },
  ],
  webServer: {
    command: `pnpm run ${appServerMode} --host 127.0.0.1 --port ${webServerPort} --strictPort`,
    // Set through `env`, not an inline `VAR=value` prefix: cmd.exe on the Windows
    // verification lane cannot parse the POSIX form.
    env: { VITE_HMR_PORT: String(webServerHmrPort) },
    port: webServerPort,
    // Never reuse outside CI. The derived port makes a clash unlikely; this makes
    // one harmless. Reusing a server we did not start is the trap being fixed —
    // it cannot be distinguished from our own, so a hash collision would put us
    // straight back to testing another worktree's code and believing the result.
    // With --strictPort, an occupied port now fails the run instead.
    reuseExistingServer: false,
    timeout: 120000,
  },
});
