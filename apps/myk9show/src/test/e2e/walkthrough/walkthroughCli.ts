/**
 * Records or checks the secretary walkthrough clips (MYK9-2935). Run from apps/myk9show against
 * the isolated stack, with the app built for it (VITE_SUPABASE_URL set to its API URL) and served:
 *
 *   pnpm walkthrough:record [clip name ...]   # narrated mp4s into WALKTHROUGH_OUT (walkthrough-out/)
 *   pnpm walkthrough:check [clip name ...]    # the same steps fast, no video or voice
 *
 * Needs psql on the PATH, SUPABASE_DB_URL (this machine's stack), E2E_SECRETARY_PASSWORD, and
 * for a recording ffmpeg, python3 with kokoro-onnx and soundfile, and KOKORO_DIR pointing at
 * kokoro-v1.0.onnx + voices-v1.0.bin. Each clip stages its own seed data first (sql/). The check
 * is run by the Walkthrough clips workflow on a throwaway stack: it leaves its changes behind.
 */
import { chromium } from '@playwright/test';
import { resolve } from 'node:path';
import { openClipDb } from './clipDb';
import { runClip, type ClipMode } from './clipRecorder';
import { CLIPS } from './clips';

async function main() {
  const [modeArg, ...wanted] = process.argv.slice(2);
  if (modeArg !== 'record' && modeArg !== 'check') {
    throw new Error('Usage: walkthroughCli.ts record|check [clip name ...]');
  }
  const mode: ClipMode = modeArg;
  const clips = wanted.length ? CLIPS.filter(c => wanted.includes(c.name)) : CLIPS;
  if (!clips.length) {
    throw new Error(
      `No clip named ${wanted.join(', ')}. Clips: ${CLIPS.map(c => c.name).join(', ')}`
    );
  }
  const password = process.env.E2E_SECRETARY_PASSWORD;
  if (!password) throw new Error('E2E_SECRETARY_PASSWORD is not set');
  if (mode === 'record' && !process.env.KOKORO_DIR) throw new Error('KOKORO_DIR is not set');

  const db = openClipDb();
  const browser = await chromium.launch();
  let failed = 0;
  try {
    for (const clip of clips) {
      try {
        const out = await runClip(browser, clip, {
          mode,
          baseUrl: process.env.WALKTHROUGH_BASE_URL ?? 'http://127.0.0.1:4173',
          supabaseUrl: process.env.VITE_SUPABASE_URL,
          email: process.env.E2E_SECRETARY_EMAIL ?? 'secretary@myk9t.com',
          password,
          workDir: resolve(process.env.WALKTHROUGH_OUT ?? 'walkthrough-out'),
          db,
        });
        console.log(out ?? `ok  ${clip.name}`);
      } catch (error) {
        failed++;
        console.error(`FAIL  ${clip.name}\n`, error);
        // A recording stops at the first failure; a check names every clip that no longer works.
        if (mode === 'record') throw error;
      }
    }
  } finally {
    await browser.close();
  }
  if (failed) process.exit(1);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
