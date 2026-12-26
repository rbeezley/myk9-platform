import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ExhibitorClassCallout } from './ExhibitorClassCallout';
import type { MyClassEntry } from './useMyEntriesInClass';

// MYK9-1195: the class page makes no place-in-line claim for a class on a
// future trial day, judged in the trial's own timezone (same rule as the
// show page's run schedule, MYK9-1173).

const rpc = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'auth-user-1' } }),
}));
vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: () => true }));
vi.mock('./useMyEntriesInClass', () => ({ useMyEntriesInClass: vi.fn() }));

import { useMyEntriesInClass } from './useMyEntriesInClass';
import { formatRunQueueState } from '@myk9/ringside/run-queue';

const entry: MyClassEntry = {
  entryId: 'e1',
  dogId: 'd1',
  dogName: 'Maggie',
  armband: '101',
  runOrder: 1,
  queue: { kind: 'waiting-unknown' },
  hasResult: false,
};

// The request leaves one timer turn after a query starts (MYK9-3605): give it that turn.
const letRequestLeave = () => new Promise(r => setTimeout(r, 20));

function setup(
  props: { trialDate?: string; trialTimezone?: string },
  queue: MyClassEntry['queue'] = entry.queue
) {
  vi.mocked(useMyEntriesInClass).mockReturnValue({
    myEntries: [{ ...entry, queue }],
    isAfterClass: false,
  });
  rpc.mockResolvedValue({ data: [{ entry_id: 'e1', place: 3, claim_state: 'live' }], error: null });
  render(<ExhibitorClassCallout classId="c1" {...props} />);
}

describe('ExhibitorClassCallout on a future trial day', () => {
  beforeEach(async () => {
    // Let an earlier test's request leave before the counts are cleared (MYK9-3605).
    await new Promise(r => setTimeout(r, 20));
    rpc.mockReset();
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('makes no place-in-line claim for a class on a later day', async () => {
    vi.setSystemTime(new Date('2026-10-17T15:00:00Z')); // Saturday
    setup({ trialDate: '2026-10-18', trialTimezone: 'America/Chicago' });
    expect(screen.getByText('Maggie')).toBeInTheDocument();
    expect(screen.getByText(/Armband/)).toBeInTheDocument();
    await letRequestLeave();
    expect(screen.queryByText('Next up')).not.toBeInTheDocument();
    expect(screen.queryByText(/3rd up|in line|ahead/)).not.toBeInTheDocument();
    expect(screen.queryByText('Waiting')).not.toBeInTheDocument();
    // No place is read for a future day: the RPC is never called.
    expect(rpc).not.toHaveBeenCalled();
  });

  it('still shows a withdrawn dog as withdrawn on a future day', async () => {
    vi.setSystemTime(new Date('2026-10-17T15:00:00Z')); // Saturday
    setup({ trialDate: '2026-10-18', trialTimezone: 'America/Chicago' }, { kind: 'withdrawn' });
    expect(screen.getByText(formatRunQueueState({ kind: 'withdrawn' }))).toBeInTheDocument();
    await letRequestLeave();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("still shows the place in line on the trial's own day", async () => {
    vi.setSystemTime(new Date('2026-10-18T15:00:00Z'));
    setup({ trialDate: '2026-10-18', trialTimezone: 'America/Chicago' });
    expect(await screen.findByText('3rd up')).toBeInTheDocument();
    expect(screen.getByText('2 dogs ahead')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalled();
  });

  it('uses the trial zone: 04:30Z Oct 15 is still Oct 14 in Chicago, so Oct 15 is a future day', async () => {
    vi.setSystemTime(new Date('2026-10-15T04:30:00Z'));
    setup({ trialDate: '2026-10-15', trialTimezone: 'America/Chicago' });
    await letRequestLeave();
    expect(screen.queryByText(/up$|ahead|Waiting/)).not.toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('counter-check: in New York the same instant is already Oct 15, so the place shows', async () => {
    vi.setSystemTime(new Date('2026-10-15T04:30:00Z')); // 00:30 Oct 15 EDT
    setup({ trialDate: '2026-10-15', trialTimezone: 'America/New_York' });
    await waitFor(() => expect(screen.getByText('3rd up')).toBeInTheDocument());
  });

  it('with no resolved zone the old behaviour stays', async () => {
    vi.setSystemTime(new Date('2026-10-17T15:00:00Z'));
    setup({ trialDate: '2026-10-18' });
    expect(await screen.findByText('3rd up')).toBeInTheDocument();
  });
});
