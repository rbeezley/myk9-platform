import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EntryStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';

const { invoke, toastError, toastInfo, toastSuccess } = vi.hoisted(() => ({
  invoke: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('sonner', () => ({
  toast: { error: toastError, success: toastSuccess, info: toastInfo },
}));
vi.mock('@/services/LoggingService', () => ({ logger: { warn: vi.fn() } }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    functions: { invoke },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }),
    }),
  },
}));

// The real groupEntriesByEmailRecipient runs here (the sibling test file mocks it).
import { sendDecisionEmailsByOwner } from './sendDecisionEmailsByOwner';

function entry(
  id: string,
  owner: { ownerId: string; ownerName: string; ownerEmail: string | null }
): EntryManagementEntry {
  return {
    id,
    dogName: `Dog ${id}`,
    armbandNumber: 1,
    classes: [],
    entryStatus: EntryStatus.ACCEPTED,
    ...owner,
  } as unknown as EntryManagementEntry;
}

const ownerA = { ownerId: 'pa', ownerName: 'Alice', ownerEmail: 'alice@example.com' };
const ownerB = { ownerId: 'pb', ownerName: 'Bob', ownerEmail: 'bob@example.com' };

function baseArgs(registrationEntries: EntryManagementEntry[]) {
  return {
    registrationId: 'r1',
    registrationEntries,
    showId: '',
    show: { name: 'Fall Trial', start_date: '2026-12-01' },
    amountDue: 120,
  };
}

function entryIdsOf(call: unknown[]): string[] {
  const body = (call[1] as { body: { entries: { entryId: string }[] } }).body;
  return body.entries.map(e => e.entryId);
}

describe('sendDecisionEmailsByOwner with the real grouper (MYK9-2495)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ data: {}, error: null });
  });

  it('sends each owner only their own entries and tells neither an amount on a two-owner form', async () => {
    await sendDecisionEmailsByOwner(
      baseArgs([entry('a1', ownerA), entry('b1', ownerB), entry('a2', ownerA)])
    );

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({
        body: expect.objectContaining({
          to: 'alice@example.com',
          registrationId: 'r1',
          entries: [
            expect.objectContaining({ entryId: 'a1' }),
            expect.objectContaining({ entryId: 'a2' }),
          ],
        }),
      })
    );
    expect(invoke).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({
        body: expect.objectContaining({
          to: 'bob@example.com',
          registrationId: 'r1',
          entries: [expect.objectContaining({ entryId: 'b1' })],
        }),
      })
    );
    const toAlice = invoke.mock.calls.find(c => c[1].body.to === 'alice@example.com')!;
    const toBob = invoke.mock.calls.find(c => c[1].body.to === 'bob@example.com')!;
    expect(entryIdsOf(toAlice)).toEqual(['a1', 'a2']);
    expect(entryIdsOf(toBob)).toEqual(['b1']);
    expect(toAlice[1].body).not.toHaveProperty('amountDue');
    expect(toBob[1].body).not.toHaveProperty('amountDue');
  });

  it.each([
    ['no address', null],
    ['a whitespace-only address', '   '],
  ])(
    'emails only the owner with an address when the other has %s, and says so',
    async (_l, bad) => {
      await sendDecisionEmailsByOwner(
        baseArgs([
          entry('a1', ownerA),
          entry('b1', { ownerId: 'pb', ownerName: 'Bob', ownerEmail: bad }),
          entry('a2', ownerA),
        ])
      );

      expect(invoke).toHaveBeenCalledTimes(1);
      expect(invoke).toHaveBeenCalledWith(
        'send-email',
        expect.objectContaining({
          body: expect.objectContaining({
            to: 'alice@example.com',
            entries: [
              expect.objectContaining({ entryId: 'a1' }),
              expect.objectContaining({ entryId: 'a2' }),
            ],
          }),
        })
      );
      expect(invoke.mock.calls[0]![1].body).not.toHaveProperty('amountDue');
      expect(toastInfo).toHaveBeenCalledWith(
        'Bob has no email address on file, so no email was sent to them.'
      );
    }
  );

  it('sends one email with every entry and the form amount on a one-owner form', async () => {
    await sendDecisionEmailsByOwner(baseArgs([entry('a1', ownerA), entry('a2', ownerA)]));

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith(
      'send-email',
      expect.objectContaining({
        body: expect.objectContaining({
          to: 'alice@example.com',
          amountDue: 120,
          entries: [
            expect.objectContaining({ entryId: 'a1' }),
            expect.objectContaining({ entryId: 'a2' }),
          ],
        }),
      })
    );
  });
});
