import { beforeEach, describe, expect, it, vi } from 'vitest';

const revision = vi.hoisted(() => ({ value: 0 }));
vi.mock('@/services/database/entries/handlerHydration', () => ({
  getHandlerPeopleHydrationRevision: () => revision.value,
}));

import { notifyAccountBoundary } from '@/lib/accountBoundary';
import {
  REPORT_HYDRATION_MAX_AGE_MS,
  createReportHydrationCache,
  freshReads,
  getReportHydrationCache,
  holdReportHydrationCache,
} from './reportHydrationCache';

const complete = (value: { complete: boolean }) => value.complete;

function setup() {
  let clock = 1_000;
  const cache = createReportHydrationCache(() => clock);
  const fetch = vi.fn(async () => ({ complete: true, n: fetch.mock.calls.length }));
  return { cache, fetch, advance: (ms: number) => (clock += ms) };
}

describe('reportHydrationCache (MYK9-3266)', () => {
  beforeEach(() => {
    revision.value = 0;
  });

  it('reuses a complete answer for the same or fewer keys', async () => {
    const { cache, fetch } = setup();
    const first = await cache.read('catalog', ['d1', 'd2'], fetch, complete);
    expect(await cache.read('catalog', ['d1', 'd2'], fetch, complete)).toBe(first);
    expect(await cache.read('catalog', ['d2'], fetch, complete)).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('asks again when a key the answer does not cover appears', async () => {
    const { cache, fetch } = setup();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    await cache.read('handlers', ['e1:h1', 'e2:h1'], fetch, complete);
    // A new handler on an existing entry is a new key too.
    await cache.read('handlers', ['e1:h2', 'e2:h1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps each slot apart', async () => {
    const { cache, fetch } = setup();
    await cache.read('catalog', ['d1'], fetch, complete);
    await cache.read('registrations', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never keeps an incomplete answer, and drops the complete one it replaced', async () => {
    const { cache } = setup();
    const ok = vi.fn(async () => ({ complete: true }));
    const partial = vi.fn(async () => ({ complete: false }));
    await cache.read('registrations', ['d1'], ok, complete);
    await cache.read('registrations', ['d1', 'd2'], partial, complete);
    await cache.read('registrations', ['d1'], partial, complete);
    expect(ok).toHaveBeenCalledTimes(1);
    expect(partial).toHaveBeenCalledTimes(2);
  });

  it('a dog change drops the catalog and registration answers, not the handler answer', async () => {
    const { cache, fetch } = setup();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    await cache.read('catalog', ['d1'], fetch, complete);
    await cache.read('registrations', ['d1'], fetch, complete);
    cache.invalidateDogReads();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    await cache.read('catalog', ['d1'], fetch, complete);
    await cache.read('registrations', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('does not keep an answer that was in flight when dogs changed', async () => {
    const { cache } = setup();
    let release: (value: { complete: boolean }) => void = () => undefined;
    const slow = vi.fn(
      () =>
        new Promise<{ complete: boolean }>(resolve => {
          release = resolve;
        })
    );
    const pending = cache.read('registrations', ['d1'], slow, complete);
    cache.invalidateDogReads();
    release({ complete: true });
    await pending;
    const fresh = vi.fn(async () => ({ complete: true }));
    await cache.read('registrations', ['d1'], fresh, complete);
    expect(fresh).toHaveBeenCalledTimes(1);
  });

  it('asks again once handler people finish hydrating', async () => {
    const { cache, fetch } = setup();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    revision.value = 1;
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('asks again once the answer is older than the max age', async () => {
    const { cache, fetch, advance } = setup();
    await cache.read('catalog', ['d1'], fetch, complete);
    advance(REPORT_HYDRATION_MAX_AGE_MS - 1);
    await cache.read('catalog', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(1);
    advance(1);
    await cache.read('catalog', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a fresh read always asks the server and keeps its answer for the next re-read', async () => {
    const { cache, fetch } = setup();
    await cache.read('catalog', ['d1'], fetch, complete);
    const fresh = await freshReads(cache).read('catalog', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(await cache.read('catalog', ['d1'], fetch, complete)).toBe(fresh);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('clear drops every answer and any read in flight', async () => {
    const { cache, fetch } = setup();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    let release: (value: { complete: boolean }) => void = () => undefined;
    const pending = cache.read(
      'catalog',
      ['d1'],
      () =>
        new Promise<{ complete: boolean }>(resolve => {
          release = resolve;
        }),
      complete
    );
    cache.clear();
    release({ complete: true });
    await pending;
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    await cache.read('catalog', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('the shared per-show cache (MYK9-3266)', () => {
  const fetchOnce = () => vi.fn(async () => ({ complete: true }));

  it('gives one cache per show', () => {
    expect(getReportHydrationCache('show-a')).toBe(getReportHydrationCache('show-a'));
    expect(getReportHydrationCache('show-b')).not.toBe(getReportHydrationCache('show-a'));
  });

  it('keeps answers while a reader holds it, and drops them when the last reader lets go', async () => {
    const releaseA = holdReportHydrationCache('show-hold');
    const releaseB = holdReportHydrationCache('show-hold');
    const cache = getReportHydrationCache('show-hold');
    const fetch = fetchOnce();
    await cache.read('registrations', ['d1'], fetch, complete);
    releaseA();
    releaseA();
    await cache.read('registrations', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(1);
    releaseB();
    await Promise.resolve();
    await cache.read('registrations', ['d1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('drops every answer when the signed-in account changes', async () => {
    const release = holdReportHydrationCache('show-account');
    const cache = getReportHydrationCache('show-account');
    const fetch = fetchOnce();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    notifyAccountBoundary();
    await cache.read('handlers', ['e1:h1'], fetch, complete);
    expect(fetch).toHaveBeenCalledTimes(2);
    release();
  });
});
