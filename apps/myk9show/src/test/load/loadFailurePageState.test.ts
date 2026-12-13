import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import {
  FailurePageStateCollector,
  MAX_PAGE_STATES_PER_SHARD,
  redactPageText,
  summarizeScripts,
} from './loadFailurePageState';

function fakePage(snapshot: unknown, failure?: Error) {
  const handlers: Array<(message: { type: () => string; text: () => string }) => void> = [];
  const events = new Map<string, Array<(payload: unknown) => void>>();
  const page = {
    on: (event: string, handler: (payload: never) => void) => {
      if (event === 'console') handlers.push(handler as (typeof handlers)[number]);
      events.set(event, [...(events.get(event) ?? []), handler as (payload: unknown) => void]);
    },
    evaluate: vi.fn(async () => {
      if (failure) throw failure;
      return snapshot;
    }),
  };
  const emit = (event: string, payload: unknown) =>
    (events.get(event) ?? []).forEach(handler => handler(payload));
  return { page: page as unknown as Page, handlers, emit };
}

const snapshot = {
  title: 'Run order',
  headings: ['Run order'],
  text: 'Signed in as judge@example.com   Loading classes',
  dogCards: 0,
  submitButtons: 0,
  online: true,
  rootChildren: 0,
  readyState: 'complete',
  scriptTimings: [
    { duration: 120.4, status: 200 },
    { duration: 4200.2, status: 200 },
    { duration: 300, status: 500 },
    { duration: 50 },
  ],
};

describe('failure page state', () => {
  it('redacts emails, collapses whitespace and bounds the excerpt', () => {
    expect(redactPageText('a@b.co   x')).toBe('<email> x');
    expect(redactPageText('y'.repeat(900))).toHaveLength(400);
  });

  it('counts a failed script once, as failed, and tolerates a missing status', () => {
    expect(summarizeScripts([])).toEqual({ loaded: 0, failed: 0, slowestMs: 0 });
    expect(
      summarizeScripts([
        { duration: 10.6 },
        { duration: 900, status: 404 },
        { duration: 5, status: 200 },
      ])
    ).toEqual({ loaded: 2, failed: 1, slowestMs: 900 });
  });

  it('writes what the page showed and its recent console errors', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'page-state-'));
    const collector = new FailurePageStateCollector(3, directory);
    const { page, handlers } = fakePage(snapshot);
    collector.watch(page);
    handlers[0]({ type: () => 'error', text: () => 'Failed to load resource: 504' });
    handlers[0]({ type: () => 'log', text: () => 'ignored' });
    await collector.capture(page, 'run-order-read', '/at-show/s/class/c');
    await collector.flush();
    const written = JSON.parse(await readFile(join(directory, 'shard-3-page-states.json'), 'utf8'));
    expect(written).toEqual([
      {
        workload: 'run-order-read',
        route: '/at-show/s/class/c',
        title: 'Run order',
        headings: ['Run order'],
        textExcerpt: 'Signed in as <email> Loading classes',
        dogCards: 0,
        submitButtons: 0,
        online: true,
        consoleErrors: ['Failed to load resource: 504'],
        pageErrors: [],
        badRequests: [],
        rootChildren: 0,
        readyState: 'complete',
        scripts: { loaded: 3, failed: 1, slowestMs: 4200 },
      },
    ]);
  });

  it('redacts credentials in page text, console errors and the route', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'page-state-'));
    const collector = new FailurePageStateCollector(2, directory);
    const { page, handlers } = fakePage({ ...snapshot, text: 'Bearer abc.def.ghi expired' });
    collector.watch(page);
    handlers[0]({
      type: () => 'error',
      text: () => 'GET /rest?apikey=sekret failed, token=hunter2',
    });
    await collector.capture(page, 'w', '/s/class?access_token=xyz');
    await collector.flush();
    const raw = await readFile(join(directory, 'shard-2-page-states.json'), 'utf8');
    expect(raw).not.toMatch(/abc\.def|sekret|hunter2|xyz/);
    expect(raw).toContain('[REDACTED]');
  });

  it('records page errors and failed requests without query strings', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'page-state-'));
    const collector = new FailurePageStateCollector(6, directory);
    const { page, emit } = fakePage(snapshot);
    collector.watch(page);
    emit('pageerror', { message: 'TypeError: x is undefined' });
    emit('response', {
      status: () => 500,
      url: () => 'https://p.supabase.co/rest/v1/entries?apikey=sekret&id=1',
    });
    emit('response', { status: () => 200, url: () => 'https://p.supabase.co/ok' });
    emit('requestfailed', {
      url: () => 'https://p.supabase.co/rest/v1/classes?token=abc',
      failure: () => ({ errorText: 'net::ERR_ABORTED' }),
    });
    await collector.capture(page, 'w', '/r');
    await collector.flush();
    const raw = await readFile(join(directory, 'shard-6-page-states.json'), 'utf8');
    const [state] = JSON.parse(raw);
    expect(state.pageErrors).toEqual(['TypeError: x is undefined']);
    expect(state.badRequests).toEqual([
      '500 p.supabase.co/rest/v1/entries',
      'failed p.supabase.co/rest/v1/classes net::ERR_ABORTED',
    ]);
    expect(raw).not.toMatch(/sekret|abc/);
  });

  it('keeps the cap and a valid file when many sessions fail at the same time', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'page-state-'));
    const collector = new FailurePageStateCollector(4, directory);
    const { page } = fakePage(snapshot);
    await Promise.all(
      Array.from({ length: MAX_PAGE_STATES_PER_SHARD + 6 }, (_value, index) =>
        collector.capture(page, 'w', `/r${index}`)
      )
    );
    await collector.flush();
    const written = JSON.parse(await readFile(join(directory, 'shard-4-page-states.json'), 'utf8'));
    expect(written).toHaveLength(MAX_PAGE_STATES_PER_SHARD);
  });

  it('does not throw or write anything when nothing failed or the directory is unwritable', async () => {
    const blocker = join(await mkdtemp(join(tmpdir(), 'page-state-')), 'file');
    await writeFile(blocker, 'x');
    const collector = new FailurePageStateCollector(5, join(blocker, 'sub'));
    await expect(collector.flush()).resolves.toBeUndefined();
    await collector.capture(fakePage(snapshot).page, 'w', '/r');
    await expect(collector.flush()).resolves.toBeUndefined();
  });

  it('never throws when the snapshot fails, and stops after the per-shard cap', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'page-state-'));
    const collector = new FailurePageStateCollector(1, directory);
    const broken = fakePage(snapshot, new Error('page closed'));
    await expect(collector.capture(broken.page, 'w', '/r')).resolves.toBeUndefined();
    const ok = fakePage(snapshot);
    for (let index = 0; index < MAX_PAGE_STATES_PER_SHARD + 3; index += 1) {
      await collector.capture(ok.page, 'w', `/r${index}`);
    }
    await collector.flush();
    const written = JSON.parse(await readFile(join(directory, 'shard-1-page-states.json'), 'utf8'));
    expect(written).toHaveLength(MAX_PAGE_STATES_PER_SHARD);
  });
});
