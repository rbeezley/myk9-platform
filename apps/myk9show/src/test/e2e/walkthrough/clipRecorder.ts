import { execSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Locator, Page } from '@playwright/test';
import type { ClipDb } from './clipDb';
import { mixNarration, narrate, type NarrationEvent } from './narration';
import { OVERLAY } from './overlay';
import { assertAppUsesStack, assertSessionIsInDb, blockHostedBackend } from './localStackGuard';

/** One caption: the small step label, the words on screen, and (when it differs) the spoken words. */
export interface ClipLine {
  step?: string;
  text: string;
  narration?: string;
}

export type ClipLines<K extends string> = Record<K, ClipLine>;

/** What a clip's setup hands to its run: where to start, and any ids the seed day decided. */
export interface ClipSetup {
  startPath: string;
  params?: Record<string, string>;
}

export interface ClipDefinition<K extends string> {
  /** File-safe name: the output video is named after it. */
  name: string;
  lines: ClipLines<K>;
  /** Stages the clip's own seed data and says where it starts. */
  setup(db: ClipDb): ClipSetup;
  /** Resolves when the first page of the clip has drawn; the recording starts here. */
  ready(page: Page): Promise<void>;
  run(c: ClipRun<K>, params: Record<string, string>): Promise<void>;
}

/** Record makes the narrated video; check runs the same steps fast, with no video or voice. */
export type ClipMode = 'record' | 'check';

export interface ClipRunOptions {
  mode: ClipMode;
  baseUrl: string;
  /** The isolated stack's API URL the app must have been built for. */
  supabaseUrl: string | undefined;
  email: string;
  password: string;
  /** Record mode: where the videos and spoken-line cache go. */
  workDir: string;
  db: ClipDb;
}

export interface ClipRun<K extends string> {
  page: Page;
  /** A check picks the deterministic choice where a recording picks the showier one. */
  mode: ClipMode;
  /** For asserting what a step did to the data, not just that its button was there. */
  db: ClipDb;
  caption(key: K): Promise<void>;
  clearCaption(): Promise<void>;
  pause(ms: number): Promise<void>;
  moveTo(target: Locator): Promise<Locator>;
  click(target: Locator, afterMs?: number): Promise<void>;
  type(target: Locator, text: string, afterMs?: number): Promise<void>;
}

const VIEWPORT = { width: 1280, height: 800 };
/** A step waiting on a button that is gone fails in this long, never hangs. */
const ACTION_TIMEOUT_MS = 15_000;

function newContext(
  browser: Browser,
  baseURL: string,
  extra: Parameters<Browser['newContext']>[0] = {}
) {
  return browser.newContext({ viewport: VIEWPORT, baseURL, ...extra }).then(ctx => {
    ctx.setDefaultTimeout(ACTION_TIMEOUT_MS);
    return ctx;
  });
}

async function signInState(browser: Browser, opts: ClipRunOptions) {
  const ctx = await newContext(browser, opts.baseUrl);
  const hostedBackend = blockHostedBackend(ctx);
  const page = await ctx.newPage();
  await page.goto('/sign-in?returnTo=%2F');
  await page.waitForTimeout(1500);
  // Before any credential is typed: the app must talk to this machine's stack.
  hostedBackend.assertNone();
  await page.getByTestId('credential-input').fill(opts.email);
  await page.getByTestId('password-input').fill(opts.password);
  await page.getByTestId('sign-in-button').click();
  await page.waitForURL(u => !u.pathname.includes('/sign-in'), { timeout: 30000 });
  await page.waitForTimeout(2500);
  const state = await ctx.storageState();
  await ctx.close();
  return state;
}

/**
 * Runs one clip in the given browser and returns the narrated video's path (record mode) or
 * undefined (check mode). Any step that cannot find its button or text throws, which is how
 * a page change that broke the clip is noticed.
 */
export async function runClip<K extends string>(
  browser: Browser,
  def: ClipDefinition<K>,
  opts: ClipRunOptions
): Promise<string | undefined> {
  const record = opts.mode === 'record';
  await assertAppUsesStack(opts.baseUrl, opts.supabaseUrl);
  const speed = record ? 1 : 0.6;
  const state = await signInState(browser, opts);
  // The browser's stack is now proven to be the SQL connection's: only then is anything staged.
  assertSessionIsInDb(state, opts.db);
  const setup = def.setup(opts.db);
  const dir = join(opts.workDir, 'video', def.name);
  if (record) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
  }
  const t0 = Date.now();
  const ctx = await newContext(browser, opts.baseUrl, {
    storageState: state,
    ...(record ? { recordVideo: { dir, size: VIEWPORT } } : {}),
  });
  blockHostedBackend(ctx);
  await ctx.addInitScript(OVERLAY);
  // No welcome tour invitation in a recorded clip (MYK9-3590).
  await ctx.addInitScript(() => localStorage.setItem('myk9:welcome-tour:off', '1'));
  const page = await ctx.newPage();

  const events: NarrationEvent[] = [];
  let trim = 0;
  let started = false;
  let audioEnd = 0;
  const elapsed = () => (Date.now() - t0) / 1000 - trim;

  const run: ClipRun<K> = {
    page,
    mode: opts.mode,
    db: opts.db,
    async caption(key) {
      const line = def.lines[key];
      if (record && started) {
        const spoken = narrate(line.narration ?? line.text, opts.workDir);
        const wait = audioEnd - elapsed();
        if (wait > 0) await page.waitForTimeout(wait * 1000);
        const startSeconds = elapsed();
        events.push({ startSeconds, file: spoken.file });
        audioEnd = startSeconds + spoken.seconds + 0.5;
      }
      await setCaption(page, line);
    },
    clearCaption: () => setCaption(page, null),
    pause: ms => page.waitForTimeout(ms * speed),
    async moveTo(raw) {
      const target = raw.first();
      await target.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      await page.waitForTimeout(150 * speed);
      const box = await target.boundingBox();
      if (!box) throw new Error(`No box for ${target}`);
      await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height / 2, 30), {
        steps: record ? 28 : 4,
      });
      await page.waitForTimeout(250 * speed);
      return target;
    },
    async click(target, afterMs = 700) {
      await run.moveTo(target);
      await page.mouse.down();
      await page.waitForTimeout(80);
      await page.mouse.up();
      await page.waitForTimeout(afterMs * speed);
    },
    async type(target, text, afterMs = 500) {
      const field = await run.moveTo(target);
      await page.mouse.down();
      await page.mouse.up();
      await field.fill('');
      await field.pressSequentially(text, { delay: record ? 90 : 5 });
      if ((await field.inputValue()) !== text) await field.fill(text);
      await page.waitForTimeout(afterMs * speed);
    },
  };

  try {
    await page.goto(setup.startPath);
    await page.waitForTimeout(2500 * speed);
    await def.ready(page);
    trim = Math.max(0, (Date.now() - t0) / 1000 - 0.4);
    started = true;
    await def.run(run, setup.params ?? {});
    if (!record) return undefined;

    await page.waitForTimeout(Math.max(600, (audioEnd - elapsed()) * 1000 + 400));
    const video = page.video();
    await ctx.close();
    const source = await video!.path();
    const silent = join(opts.workDir, `${def.name}.mp4`);
    execSync(
      `ffmpeg -y -loglevel error -ss ${trim.toFixed(2)} -i "${source}" -c:v libx264 -pix_fmt yuv420p -crf 23 -preset medium -movflags +faststart "${silent}"`
    );
    const narrated = join(opts.workDir, `${def.name}-narrated.mp4`);
    mixNarration(silent, events, narrated);
    return narrated;
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

async function setCaption(page: Page, line: ClipLine | null) {
  const data = line ? { text: line.text, step: line.step } : null;
  await page
    .evaluate(d => {
      sessionStorage.setItem('__capd', d ? JSON.stringify(d) : '');
      (window as unknown as { __setCap?: (x: unknown) => void }).__setCap?.(d);
    }, data)
    .catch(() => undefined);
}
