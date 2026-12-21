import type { CDPSession, Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { LoadMetrics } from './loadMetrics';
import { describeWriteSeries, mergeWriteSeries, WriteSeries } from './loadWriteSeries';

const SCORE_URL = 'https://project.supabase.co/rest/v1/rpc/ringside_update_entry';

async function harness() {
  const listeners = new Map<string, (event: never) => void>();
  const session = {
    send: vi.fn().mockResolvedValue({}),
    on(event: string, listener: (event: never) => void) {
      listeners.set(event, listener);
      return session;
    },
  } as unknown as CDPSession;
  const page = {
    context: () => ({ newCDPSession: vi.fn().mockResolvedValue(session) }),
  } as unknown as Page;
  const metrics = new LoadMetrics();
  await metrics.attach(page);
  const emit = (name: string, event: object) => listeners.get(name)?.(event as never);
  return {
    metrics,
    sent(id: string, method: string, url: string, t: number, postData?: string) {
      emit('Network.requestWillBeSent', {
        requestId: id,
        timestamp: t,
        request: { url, method, ...(postData !== undefined && { postData }) },
      });
    },
    responded(id: string, url: string, status: number, t: number) {
      emit('Network.responseReceived', { requestId: id, timestamp: t, response: { url, status } });
    },
    finished: (id: string) => emit('Network.loadingFinished', { requestId: id }),
    failed: (id: string, canceled = true) =>
      emit('Network.loadingFailed', { requestId: id, canceled }),
  };
}

function series(h: Awaited<ReturnType<typeof harness>>) {
  // Through the public path every shard artifact uses, not the private field.
  const observation = h.metrics.buildObservation({
    concurrentSessions: 1,
    ringsideSessions: 1,
    sessionLifecycle: {} as never,
    generator: {} as never,
    elapsedMs: 1_000,
    maxReplicationQueueDepth: 0,
    finalReplicationQueueDepth: 0,
    parkedReplicationWrites: 0,
    queueTelemetryFailures: 0,
    expectedPersistedScores: 0,
    persistedScores: 0,
  }).writeSeries;
  if (!observation) throw new Error('buildObservation dropped the write series');
  return { samples: h.metrics.samples(), observation };
}

describe('method-aware write series (MYK9-3329)', () => {
  it('counts one save for OPTIONS + POST and keeps the historical counters as they were', async () => {
    const h = await harness();
    h.sent('o', 'OPTIONS', SCORE_URL, 10);
    h.responded('o', SCORE_URL, 204, 10.01);
    h.finished('o');
    h.sent('p', 'POST', SCORE_URL, 10.02, JSON.stringify({ p_entry_id: 'e1', p_v: 1 }));
    h.responded('p', SCORE_URL, 200, 11.22);
    h.finished('p');

    const { samples, observation } = series(h);
    expect(samples.scoringDurationsMs).toHaveLength(2);
    expect(samples.scoringSaveDurationsMs).toHaveLength(1);
    expect(samples.scoringSaveDurationsMs?.[0]).toBeCloseTo(1_200, 0);
    expect(observation.scoringSaves).toBe(1);
    expect(observation.preflights).toEqual({ total: 1, api: 1, scoring: 1 });
    expect(observation.scoringSaveP95Ms).toBeCloseTo(1_200, 0);
    expect(observation.failedRequests).toBe(0);
  });

  it('treats two different writes to the same entry as distinct and a repeated payload as a replay', async () => {
    const h = await harness();
    const send = (id: string, body: object) => {
      h.sent(id, 'POST', SCORE_URL, 1, JSON.stringify(body));
      h.responded(id, SCORE_URL, 200, 1.1);
      h.finished(id);
    };
    send('a', { p_entry_id: 'e1', p_result: 'q' });
    send('b', { p_entry_id: 'e1', p_in_ring: true });
    send('c', { p_entry_id: 'e1', p_result: 'q' });
    const { observation } = series(h);
    expect(observation.scoringDistinctWrites).toBe(2);
    expect(observation.scoringReplays).toBe(1);
  });

  it('keeps a 304 out of the save and request counts', async () => {
    const h = await harness();
    h.sent('s', 'GET', 'https://app.example/styles.css', 1);
    h.responded('s', 'https://app.example/styles.css', 304, 1.01);
    h.finished('s');
    const { observation } = series(h);
    expect(observation.cacheResponses).toBe(1);
    expect(observation.requests).toBe(0);
    expect(observation.failedRequests).toBe(0);
  });

  it('records a save aborted before headers as no response, never as a save', async () => {
    const h = await harness();
    h.sent('x', 'POST', SCORE_URL, 1, '{}');
    h.failed('x');
    const { observation } = series(h);
    expect(observation.scoringSaves).toBe(0);
    expect(observation.scoringSaveNoResponse).toBe(1);
    expect(observation.failedRequests).toBe(1);
  });

  it('records headers without a body as incomplete, including one still unfinished at the end', async () => {
    const h = await harness();
    h.sent('i', 'POST', SCORE_URL, 1, '{"a":1}');
    h.responded('i', SCORE_URL, 200, 1.5);
    h.failed('i', false);
    h.sent('u', 'POST', SCORE_URL, 2, '{"a":2}');
    h.responded('u', SCORE_URL, 200, 2.5);
    const { observation } = series(h);
    expect(observation.scoringSaves).toBe(0);
    expect(observation.scoringSaveIncompleteBody).toBe(2);
    expect(observation.failedRequests).toBe(2);
  });

  it('counts a non-2xx save response as an HTTP error with its time', async () => {
    const h = await harness();
    h.sent('e', 'POST', SCORE_URL, 1, '{}');
    h.responded('e', SCORE_URL, 504, 9);
    h.finished('e');
    const { observation } = series(h);
    expect(observation.scoringSaveHttpErrors).toBe(1);
    expect(observation.failedRequests).toBe(1);
    expect(observation.scoringSaves).toBe(1);
    expect(observation.scoringSaveP95Ms).toBeCloseTo(8_000, 0);
  });

  it('cannot establish a save time from preflights alone', async () => {
    const h = await harness();
    for (const id of ['p1', 'p2']) {
      h.sent(id, 'OPTIONS', SCORE_URL, 1);
      h.responded(id, SCORE_URL, 204, 1.01);
      h.finished(id);
    }
    const { observation } = series(h);
    expect(observation.scoringSaves).toBe(0);
    expect(observation.scoringSaveP95Ms).toBeNull();
    expect(observation.preflights.scoring).toBe(2);
  });

  it('merges shards by pooling samples and summing every counter', () => {
    const shardA = new WriteSeries();
    const shardB = new WriteSeries();
    const save = (w: WriteSeries, id: string, ms: number, status: number, body: string) => {
      w.response({
        requestId: id,
        method: 'POST',
        url: SCORE_URL,
        status,
        durationMs: ms,
        postData: body,
      });
      w.finished(id);
    };
    save(shardA, 'a1', 100, 200, '1');
    save(shardA, 'a2', 200, 200, '1');
    save(shardA, 'a3', 300, 504, '2');
    shardA.response({
      requestId: 'ao',
      method: 'OPTIONS',
      url: SCORE_URL,
      status: 204,
      durationMs: 1,
    });
    shardA.response({
      requestId: 'as',
      method: 'GET',
      url: 'https://x/a.css',
      status: 304,
      durationMs: 1,
    });
    shardB.response({
      requestId: 'b1',
      method: 'POST',
      url: SCORE_URL,
      status: 200,
      durationMs: 4_000,
      postData: '3',
    });
    shardB.finished('b1');
    shardB.failed({ requestId: 'b2', method: 'POST', url: SCORE_URL, hadResponse: false });
    const part = (w: WriteSeries) => ({ observation: w.observation(), samples: w.samples() });

    const merged = mergeWriteSeries([part(shardA), part(shardB)]);
    expect(merged).toMatchObject({
      scoringSaves: 4,
      scoringSaveP95Ms: 4_000,
      scoringSaveHttpErrors: 1,
      scoringSaveNoResponse: 1,
      scoringSaveIncompleteBody: 0,
      scoringDistinctWrites: 3,
      scoringReplays: 1,
      preflights: { total: 1, api: 1, scoring: 1 },
      cacheResponses: 1,
      apiResponses: 4,
      requests: 5,
      failedRequests: 2,
    });
    expect(mergeWriteSeries([part(shardA), {}])).toBeUndefined();
    expect(describeWriteSeries(undefined)).toBe('missing');
    expect(describeWriteSeries(merged)).toContain('saves 4 (p95 4000 ms)');
    expect(describeWriteSeries(new WriteSeries().observation())).toContain('p95 missing');
  });
});
