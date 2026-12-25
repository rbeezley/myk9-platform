import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EntryStatus as SecretaryEntryStatus,
  PaymentStatus,
} from '@/types/show-registration-types';
import {
  changeSecretaryEntryStatus,
  removeEntryAsManager,
  setEntryLifecycleStatus,
} from './lifecycle';

const { updateEntryStatus, auditLog } = vi.hoisted(() => ({
  updateEntryStatus: vi.fn(),
  auditLog: vi.fn(),
}));

vi.mock('./secretary', () => ({
  updateEntryStatus: (...args: unknown[]) => updateEntryStatus(...args),
}));

vi.mock('@/services/AuditService', () => ({
  auditService: {
    log: (...args: unknown[]) => auditLog(...args),
  },
}));

describe('Entry lifecycle transitions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateEntryStatus.mockResolvedValue({ data: { id: 'entry-1' }, error: null });
  });

  it('sets an explicit lifecycle status through one seam', async () => {
    await setEntryLifecycleStatus({
      entryId: 'entry-1',
      status: 'withdrawn',
      reason: 'Handler conflict',
    });

    expect(updateEntryStatus).toHaveBeenCalledWith(
      'entry-1',
      'withdrawn',
      'Handler conflict',
      undefined,
      undefined,
      undefined
    );
  });

  it('hands the check-in context to the status write (MYK9-1384)', async () => {
    const checkInContext = { previousEntryStatus: 'scratched', priorCheckInStatus: 'checked-in' };
    await setEntryLifecycleStatus({
      entryId: 'entry-1',
      status: 'confirmed',
      checkInContext: checkInContext as never,
    });

    expect(updateEntryStatus).toHaveBeenCalledWith(
      'entry-1',
      'confirmed',
      undefined,
      undefined,
      undefined,
      checkInContext
    );
  });

  it('changeSecretaryEntryStatus derives previousEntryStatus from the entry and passes priorCheckInStatus', async () => {
    const entry = {
      id: 'entry-1',
      registrationId: 'reg-1',
      entryNumber: '42',
      showId: 'show-1',
      dogId: 'dog-1',
      dogName: 'Rex',
      ownerName: 'Alice',
      ownerEmail: 'alice@example.test',
      handlerName: 'Alice',
      classes: [],
      totalFee: 20,
      paidAmount: 20,
      entryStatus: SecretaryEntryStatus.SCRATCHED,
      paymentStatus: PaymentStatus.PENDING,
      submittedAt: new Date('2026-01-01'),
      lastUpdated: new Date('2026-01-01'),
    };

    await changeSecretaryEntryStatus({
      entry,
      newStatus: SecretaryEntryStatus.ACCEPTED,
      priorCheckInStatus: 'checked-in',
    });
    await changeSecretaryEntryStatus({ entry, newStatus: SecretaryEntryStatus.ACCEPTED });

    expect(updateEntryStatus.mock.calls[0]?.[5]).toEqual({
      previousEntryStatus: 'scratched',
      priorCheckInStatus: 'checked-in',
    });
    expect(updateEntryStatus.mock.calls[1]?.[5]).toEqual({
      previousEntryStatus: 'scratched',
      priorCheckInStatus: undefined,
    });
  });

  // MYK9-2712: a secretary Withdraw stores the recognised reason code beside the notes.
  it('changeSecretaryEntryStatus sends the withdrawal reason code with the notes', async () => {
    const entry = {
      id: 'entry-2',
      registrationId: 'reg-1',
      entryNumber: '43',
      showId: 'show-1',
      dogId: 'dog-1',
      dogName: 'Rex',
      ownerName: 'Alice',
      ownerEmail: 'alice@example.test',
      handlerName: 'Alice',
      classes: [],
      totalFee: 20,
      paidAmount: 20,
      entryStatus: SecretaryEntryStatus.ACCEPTED,
      paymentStatus: PaymentStatus.PENDING,
      submittedAt: new Date('2026-01-01'),
      lastUpdated: new Date('2026-01-01'),
    };

    await changeSecretaryEntryStatus({
      entry,
      newStatus: SecretaryEntryStatus.CANCELLED,
      withdrawalReason: 'vet note on file',
      withdrawalReasonCode: 'judge_change',
    });

    expect(updateEntryStatus).toHaveBeenCalledWith(
      'entry-2',
      'withdrawn',
      'vet note on file',
      expect.objectContaining({ id: 'entry-2' }),
      'judge_change',
      expect.objectContaining({ previousEntryStatus: 'confirmed' })
    );
  });

  // MYK9-632: the manager chooser's two acts. `removeEntryAsManager` is what
  // `withdrawEntry({ asShowManager: true })` routes to; before it, both choices
  // went to `rejectEntry` and stored 'withdrawn'.
  it('removeEntryAsManager writes the act the manager picked', async () => {
    await removeEntryAsManager('entry-1', 'pull');
    expect(updateEntryStatus).toHaveBeenCalledWith(
      'entry-1',
      'scratched',
      undefined,
      undefined,
      null,
      undefined
    );

    updateEntryStatus.mockClear();
    await removeEntryAsManager('entry-1', 'withdraw', 'in_season');
    expect(updateEntryStatus).toHaveBeenCalledWith(
      'entry-1',
      'withdrawn',
      undefined,
      undefined,
      'in_season',
      undefined
    );
  });
});
