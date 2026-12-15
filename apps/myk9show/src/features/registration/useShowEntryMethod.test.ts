import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => rpc(...args) } }));

import {
  confirmedShowPhase,
  fetchShowEntryMethod,
  forgetConfirmedShowPhase,
  refreshConfirmedShowPhase,
} from './useShowEntryMethod';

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
    await refreshConfirmedShowPhase('s1');
    expect(confirmedShowPhase('s1')?.phase).toBe('first_received');
  });

  it('keeps the last server answer when a refresh fails', async () => {
    rpc.mockResolvedValueOnce({ data: 'random_draw', error: null });
    await fetchShowEntryMethod('s1');
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await refreshConfirmedShowPhase('s1');
    expect(confirmedShowPhase('s1')?.phase).toBe('random_draw');
  });

  it('treats corrupt storage as no answer', () => {
    window.localStorage.setItem('myk9.showEntryPhase.v2.s1', '{"phase":"nope"}');
    expect(confirmedShowPhase('s1')).toBeNull();
  });

  it('leaves the desk closed when the method changed and the refresh fails', async () => {
    rpc.mockResolvedValueOnce({ data: 'first_received', error: null });
    await fetchShowEntryMethod('s1');
    forgetConfirmedShowPhase('s1');
    rpc.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    await refreshConfirmedShowPhase('s1');
    expect(confirmedShowPhase('s1')).toBeNull();
  });
});
