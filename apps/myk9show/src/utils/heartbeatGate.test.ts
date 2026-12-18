import { describe, expect, it } from 'vitest';
import { createHeartbeatGate } from './heartbeatGate';

const make = () =>
  createHeartbeatGate({ staleAfterMs: 60_000, baseMs: 30_000, maxMs: 120_000, random: () => 1 });

describe('createHeartbeatGate', () => {
  it('skips a tick while the previous request is still in flight', () => {
    const gate = make();
    expect(gate.begin({}, 0)).not.toBeNull();
    expect(gate.begin({}, 30_000)).toBeNull();
  });

  it('lets a new request start once the pending one is hung past staleAfterMs', () => {
    const gate = make();
    const first = gate.begin({}, 0);
    const second = gate.begin({}, 60_000);
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
  });

  it('ignores the outcome of a request that was superseded after hanging', () => {
    const gate = make();
    const hung = gate.begin({}, 0) as number;
    const live = gate.begin({}, 61_000) as number;
    gate.end(hung, false);
    expect(gate.begin({}, 62_000)).toBeNull();
    gate.end(live, true);
    expect(gate.begin({}, 63_000)).not.toBeNull();
  });

  it('doubles the wait per consecutive failure up to the cap and resets on success', () => {
    const gate = make();
    let t = 0;
    let token = gate.begin({}, t) as number;
    gate.end(token, false);
    expect(gate.begin({}, t + 58_000)).toBeNull();
    t += 60_000;
    token = gate.begin({}, t) as number;
    gate.end(token, false);
    expect(gate.begin({}, t + 118_000)).toBeNull();
    t += 120_000;
    token = gate.begin({}, t) as number;
    gate.end(token, false);
    expect(gate.begin({}, t + 118_000)).toBeNull();
    t += 120_000;
    token = gate.begin({}, t) as number;
    gate.end(token, true);
    expect(gate.begin({}, t)).not.toBeNull();
  });

  it('lets a visibility return bypass backoff but not an in-flight request', () => {
    const gate = make();
    const token = gate.begin({}, 0) as number;
    gate.end(token, false);
    expect(gate.begin({}, 1_000)).toBeNull();
    expect(gate.begin({ ignoreBackoff: true }, 1_000)).not.toBeNull();
    expect(gate.begin({ ignoreBackoff: true }, 2_000)).toBeNull();
  });

  it('never exceeds maxMs even with the largest jitter, measured from the request start', () => {
    const gate = make();
    let start = 0;
    for (let i = 0; i < 4; i += 1) {
      const token = gate.begin({ ignoreBackoff: true }, start) as number;
      gate.end(token, false);
      start += 200_000;
    }
    const last = start - 200_000;
    expect(gate.begin({}, last + 118_000)).toBeNull();
    expect(gate.begin({}, last + 119_000)).not.toBeNull();
  });
});
