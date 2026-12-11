import { test } from '@playwright/test';
import { isIsolatedTarget } from '../helpers/isolatedFixtures';
import { openClipDb } from './clipDb';
import { runClip } from './clipRecorder';
import { CLIPS } from './clips';

/**
 * Suite category: nightly (MYK9-2935). The stale-clip check for the secretary walkthrough
 * clips: each clip's steps run against the seeded demo with no video or voice. When a page
 * change moves or renames a button a clip clicks, its step times out here, and the clip
 * (recordClips.ts) needs re-recording. Each clip resets its own seed data before and after.
 *
 * Runs only against the isolated stack: it creates a show, accepts entries and scores a class.
 */
test.skip(!isIsolatedTarget(), 'Writes rows: needs the isolated Supabase target');

test.use({ serviceWorkers: 'block' });

for (const clip of CLIPS) {
  test(`walkthrough clip still works: ${clip.name}`, async ({ browser, baseURL }) => {
    test.setTimeout(240_000);
    const password = process.env.E2E_SECRETARY_PASSWORD;
    test.skip(!password, 'E2E_SECRETARY_PASSWORD is not set');
    await runClip(browser, clip, {
      mode: 'check',
      baseUrl: baseURL ?? 'http://localhost:4173',
      email: process.env.E2E_SECRETARY_EMAIL ?? 'secretary@myk9t.com',
      password: password ?? '',
      workDir: test.info().outputDir,
      db: openClipDb(),
    });
  });
}
