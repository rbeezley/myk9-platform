import { describe, expect, it } from 'vitest';
import {
  classifyRequest,
  evaluateBudget,
  summarizePhase,
  suggestBudget,
  type RequestEvent,
} from './requestBudget';

const base = 'https://x.supabase.co';
const ev = (method: string, path: string, phase = 'p'): RequestEvent => ({
  method,
  url: `${base}${path}`,
  phase,
});

describe('requestBudget', () => {
  it('counts preflights apart from API requests', () => {
    expect(classifyRequest('OPTIONS', `${base}/rest/v1/dogs`)).toBe('preflight');
    expect(classifyRequest('GET', `${base}/rest/v1/dogs`)).toBe('api');
    expect(classifyRequest('POST', `${base}/rest/v1/rpc/get_shows`)).toBe('api');
    expect(classifyRequest('POST', `${base}/auth/v1/token`)).toBe('auth');
    expect(classifyRequest('GET', 'https://app.example/assets/a.js')).toBe('other');
    expect(classifyRequest('POST', `${base}/functions/v1/stripe-checkout`)).toBe('functions');
    expect(classifyRequest('GET', `${base}/storage/v1/object/a.png`)).toBe('storage');
    expect(classifyRequest('GET', 'not a url')).toBe('other');
  });

  it('summarises one phase and groups RPCs by name', () => {
    const events = [
      ev('GET', '/rest/v1/dogs?select=id'),
      ev('GET', '/rest/v1/dogs?select=id&offset=1'),
      ev('OPTIONS', '/rest/v1/dogs'),
      ev('POST', '/rest/v1/rpc/replication_changes_since'),
      ev('GET', '/rest/v1/clubs', 'other-phase'),
    ];
    const summary = summarizePhase('p', events);
    expect(summary.api).toBe(3);
    expect(summary.preflight).toBe(1);
    expect(summary.endpoints).toEqual({
      'GET /rest/v1/dogs': 2,
      'RPC replication_changes_since': 1,
    });
  });

  it('reports a total overrun, an endpoint overrun and a missing budget', () => {
    const summary = summarizePhase('p', [ev('GET', '/rest/v1/dogs'), ev('GET', '/rest/v1/dogs')]);
    expect(evaluateBudget(summary, { maxApi: 2 })).toEqual([]);
    expect(evaluateBudget(summary, { maxApi: 1 })).toEqual(['p: 2 API requests, budget 1']);
    expect(
      evaluateBudget(summary, { maxApi: 5, maxPerEndpoint: { 'GET /rest/v1/dogs': 1 } })
    ).toEqual(['p: GET /rest/v1/dogs 2 times, budget 1']);
    expect(evaluateBudget(summary, undefined)[0]).toContain('no budget written');
  });

  it('suggests headroom over a measurement', () => {
    expect(suggestBudget({ ...summarizePhase('p', []), api: 40 }).maxApi).toBe(50);
    expect(suggestBudget({ ...summarizePhase('p', []), api: 2 }).maxApi).toBe(5);
  });
});
