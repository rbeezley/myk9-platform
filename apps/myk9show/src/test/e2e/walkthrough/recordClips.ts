/**
 * Records the secretary walkthrough clips (MYK9-2935). Run from apps/myk9show against the
 * isolated stack with the app built and served (`pnpm build && pnpm exec vite preview --port 4173`):
 *
 *   pnpm walkthrough:record            # every clip
 *   pnpm walkthrough:record clip3-show-day
 *
 * Needs ffmpeg and psql on the PATH, SUPABASE_DB_URL (this machine's stack), the secretary's
 * E2E_SECRETARY_PASSWORD, and for the voice python3 with kokoro-onnx and soundfile and
 * KOKORO_DIR pointing at kokoro-v1.0.onnx + voices-v1.0.bin. Each clip resets its own seed
 * data first (sql/), and the narrated videos land in WALKTHROUGH_OUT (default
 * walkthrough-out/). The same steps run without video or voice as the stale-clip check,
 * walkthroughClips.spec.ts.
 */
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { openClipDb } from './clipDb';
import { runClip } from './clipRecorder';
import { CLIPS } from './clips';

async function main() {
  const wanted = process.argv.slice(2);
  const clips = wanted.length ? CLIPS.filter(c => wanted.includes(c.name)) : CLIPS;
  if (!clips.length)
    throw new Error(
      `No clip named ${wanted.join(', ')}. Clips: ${CLIPS.map(c => c.name).join(', ')}`
    );
  const password = process.env.E2E_SECRETARY_PASSWORD;
  if (!password) throw new Error('E2E_SECRETARY_PASSWORD is not set');
  if (!process.env.KOKORO_DIR) throw new Error('KOKORO_DIR is not set');

  const db = openClipDb();
  const browser = await chromium.launch();
  try {
    for (const clip of clips) {
      const out = await runClip(browser, clip, {
        mode: 'record',
        baseUrl: process.env.WALKTHROUGH_BASE_URL ?? 'http://127.0.0.1:4173',
        email: process.env.E2E_SECRETARY_EMAIL ?? 'secretary@myk9t.com',
        password,
        workDir: resolve(process.env.WALKTHROUGH_OUT ?? 'walkthrough-out'),
        db,
      });
      console.log(out);
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
