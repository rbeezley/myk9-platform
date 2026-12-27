import { expect, it, vi } from 'vitest';
import { createDatabaseError } from '@/services/database/databaseError';

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: { rpc: rpcMock },
  logQuery: vi.fn(),
  createDatabaseError,
}));

import { submitShowEntries } from './writes';

// MYK9-3666: `show_desk` is the one source the server lets past a full class, so only the line
// staff chose to enter anyway may carry it. A waitlist line sent with it would be entered.
it('sends show_desk for the line entered over the limit, and organizer for the rest', async () => {
  rpcMock.mockResolvedValue({
    data: { entries: [], registration_id: 'reg-1', submission_id: 'sub-1' },
    error: null,
  });
  const line = {
    dogId: 'dog-1',
    handlerName: null,
    paymentMethod: 'check',
    clientFeeCents: 3000,
  };
  await submitShowEntries({
    showId: 'show-1',
    registrationId: 'reg-1',
    entries: [
      { ...line, classId: 'full-enter', overEntryLimit: true },
      { ...line, classId: 'full-waitlist' },
    ],
    submissionId: 'sub-1',
    paymentMethod: 'check',
    submissionSource: 'organizer',
  });

  const payload = rpcMock.mock.calls[0]?.[1] as { p_entries: Array<Record<string, unknown>> };
  expect(payload.p_entries.map(e => [e.class_id, e.submission_source])).toEqual([
    ['full-enter', 'show_desk'],
    ['full-waitlist', 'organizer'],
  ]);
});
