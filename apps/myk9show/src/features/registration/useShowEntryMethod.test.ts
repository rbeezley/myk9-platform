import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import { confirmedShowPhase, fetchShowEntryMethod, reconfirmShowPhase } from './useShowEntryMethod';

describe('confirmed show phase', () => {
  beforeEach(() => {
    window.localStorage.clear();
    rpc.mockReset();
  });

  it('knows nothing until the server has answered', () => {
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('ignores the earlier unverified hint', () => {
    window.localStorage.setItem('myk9.showEntryPhase.s1', 'random_draw');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('ignores an answer stored before a draw could be undone', () => {
    window.localStorage.setItem(
      'myk9.showEntryPhase.v2.s1',
      '{"phase":"first_received","confirmedAt":"2026-12-15T10:00:00Z"}'
    );
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('records the server answer with its time', async () => {
    rpc.mockResolvedValue({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    const confirmed = confirmedShowPhase('s1');
    expect(confirmed?.phase).toBe('random_draw');
    expect(Number.isNaN(Date.parse(confirmed?.confirmedAt ?? ''))).toBe(false);
  });

  it('moves to first-received only when the server says the draw has run', async () => {
    rpc.mockResolvedValueOnce({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await reconfirmShowPhase('s1');
    expect(confirmedShowPhase('s1')?.phase).toBe('first_received');
  });

  it('drops the old answer when an online refresh fails (fail closed)', async () => {
    rpc.mockResolvedValueOnce({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await reconfirmShowPhase('s1');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('keeps the last server answer when the device is offline', async () => {
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await fetchShowEntryMethod('s1');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await reconfirmShowPhase('s1');
    vi.restoreAllMocks();
    expect(confirmedShowPhase('s1')?.phase).toBe('first_received');
  });

  it('treats corrupt storage as no answer', () => {
    window.localStorage.setItem('myk9.showEntryPhase.v3.s1', '{"phase":"nope"}');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('leaves the desk closed when the method changed and the refresh fails', async () => {
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await fetchShowEntryMethod('s1');
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await reconfirmShowPhase('s1');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('drops the old answer after a successful method change even when offline', async () => {
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await fetchShowEntryMethod('s1');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await reconfirmShowPhase('s1', { changed: true });
    vi.restoreAllMocks();
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('does not let an older in-flight read restore a dropped answer', async () => {
    let release: (v: unknown) => void = () => {};
    rpc.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
    const inFlight = fetchShowEntryMethod('s1');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await reconfirmShowPhase('s1', { changed: true });
    vi.restoreAllMocks();
    release({ data: 'first_received', error: null });
    await expect(inFlight).resolves.toBe('first_received');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('does not let a read started before another tab dropped the answer write it back', async () => {
    let release: (v: unknown) => void = () => {};
    rpc.mockReturnValueOnce(new Promise(resolve => (release = resolve)));
    const inFlight = fetchShowEntryMethod('s1');
    // Another tab drops the answer: it only touches shared storage, never this tab's memory.
    window.localStorage.setItem('myk9.showEntryPhaseGen.v2.s1', '1');
    release({ data: 'first_received', error: null });
    await expect(inFlight).resolves.toBe('first_received');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('advances the shared generation when this tab drops the answer', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await reconfirmShowPhase('s1', { changed: true });
    vi.restoreAllMocks();
    expect(Number(window.localStorage.getItem('myk9.showEntryPhaseGen.v2.s1'))).toBeGreaterThan(0);
  });

  it('keeps no answer while the draw can still be undone, not even an older one', async () => {
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await fetchShowEntryMethod('s1');
    rpc.mockResolvedValueOnce({ data: 'first_received_reversible', error: null });
    await expect(fetchShowEntryMethod('s1')).resolves.toBe('first_received');
    expect(confirmedShowPhase('s1')).toBeNull();
  });
});
