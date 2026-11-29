/**
 * MYK9-2506: Email Exhibitor on an entry form sends ONE email per dog owner. A form can carry
 * dogs of two owners (the secretary's Add entry); each owner hears only about their own dogs,
 * and the form-wide amount due is never put in a split email.
 */
import { act, renderHook } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { useEntryManagementActions } from '../useEntryManagementActions';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@/services/database/supabaseClient', () => {
  const showQuery = {
    select: () => showQuery,
    eq: () => showQuery,
    maybeSingle: async () => ({ data: null, error: null }),
  };
  return { supabase: { from: () => showQuery, functions: { invoke } } };
});
vi.mock('@/services/AuditService', () => ({ auditService: { log: vi.fn(), logAction: vi.fn() } }));
vi.mock('@/services/LoggingService', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), info: vi.fn() }),
}));

type ActionProps = Parameters<typeof useEntryManagementActions>[0];

function makeEntry(overrides: Partial<EntryManagementEntry>): EntryManagementEntry {
  return {
    id: 'entry-1',
    registrationId: 'registration-1',
    entryNumber: '',
    showId: 'show-1',
    dogId: 'dog-1',
    dogName: 'Ditto',
    ownerName: 'Owen Owner',
    ownerEmail: 'owen@example.test',
    ownerId: 'person-owen',
    handlerName: 'Hannah Handler',
    handlerId: 'person-hannah',
    classes: [{ id: 'cls-1', name: 'Novice A', number: '1', fee: 25, status: 'entered' }],
    totalFee: 25,
    paidAmount: 0,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PENDING,
    submittedAt: new Date('2026-05-08T12:00:00Z'),
    lastUpdated: new Date('2026-05-08T12:00:00Z'),
    ...overrides,
  };
}

const owen = makeEntry({ id: 'entry-owen', dogName: 'Ditto', armbandNumber: '101' });
const olive = makeEntry({
  id: 'entry-olive',
  dogId: 'dog-2',
  dogName: 'Pepper',
  armbandNumber: '102',
  ownerName: 'Olive Other',
  ownerEmail: 'olive@example.test',
  ownerId: 'person-olive',
});

function renderActions(entries: EntryManagementEntry[]) {
  return renderHook(() =>
    useEntryManagementActions({
      entries,
      setEntries: vi.fn(),
      selectedShowId: 'show-1',
      selectedShow: { id: 'show-1', name: 'Fall Trial', start_date: '2026-12-05' },
      showTimeZone: 'America/Chicago',
      setError: vi.fn(),
      user: { id: 'secretary-1' },
    } as unknown as ActionProps)
  );
}

function sentBodies() {
  return invoke.mock.calls.map(
    ([, options]) => (options as { body: Record<string, unknown> }).body
  );
}

describe('Email Exhibitor with two owners on one entry form (MYK9-2506)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    invoke.mockResolvedValue({ data: { success: true }, error: null });
  });

  it('sends each owner one email holding only their own dog', async () => {
    const { result } = renderActions([owen, olive]);

    await act(async () => {
      await result.current.handleSendDecisionEmail('registration-1', 'See you there', 40);
    });

    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenCalledWith('send-email', {
      body: expect.objectContaining({
        to: 'owen@example.test',
        exhibitorName: 'Owen Owner',
        message: 'See you there',
        entries: [expect.objectContaining({ entryId: 'entry-owen', dogName: 'Ditto' })],
      }),
    });
    expect(invoke).toHaveBeenCalledWith('send-email', {
      body: expect.objectContaining({
        to: 'olive@example.test',
        exhibitorName: 'Olive Other',
        entries: [expect.objectContaining({ entryId: 'entry-olive', dogName: 'Pepper' })],
      }),
    });
    // The form's amount due is the whole form's; it is never put in one owner's email.
    for (const body of sentBodies()) expect(body).not.toHaveProperty('amountDue');
  });

  it('still emails the owner who has an address when the other has none', async () => {
    const { result } = renderActions([makeEntry({ ...owen, ownerEmail: '' }), olive]);

    await act(async () => {
      await result.current.handleSendDecisionEmail('registration-1');
    });

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(sentBodies()[0]).toMatchObject({
      to: 'olive@example.test',
      entries: [expect.objectContaining({ entryId: 'entry-olive' })],
    });
    expect(toast.info).toHaveBeenCalledWith(expect.stringContaining('Owen Owner has no email'));
  });

  it('keeps the amount due when the form has one owner', async () => {
    const { result } = renderActions([owen, makeEntry({ id: 'entry-owen-2', dogName: 'Ditto' })]);

    await act(async () => {
      await result.current.handleSendDecisionEmail('registration-1', undefined, 40);
    });

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(sentBodies()[0]).toMatchObject({ to: 'owen@example.test', amountDue: 40 });
    expect((sentBodies()[0]?.entries as unknown[]).length).toBe(2);
  });
});
