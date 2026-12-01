import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitOfflineLateEntry } from './submitOfflineLateEntry';
import { DESK_PAYMENT_NOT_ALLOWED_MESSAGE, entrySubmitErrorMessage } from './entrySubmitErrorCopy';

const { createEntryMock, upsertAssignedArmbandMock } = vi.hoisted(() => ({
  createEntryMock: vi.fn(),
  upsertAssignedArmbandMock: vi.fn(),
}));

// The refusal happens before any device read, so only the writers need a stand-in.
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { createEntry: createEntryMock },
  replicatedArmbandsTable: { upsertAssignedArmband: upsertAssignedArmbandMock },
  replicatedDogRegistrationsTable: {},
  replicatedDogsTable: {},
  replicatedShowsTable: {},
}));

// MYK9-2656: the offline late entry refuses a held paid-at-desk method from a caller who may
// not record money, before any local write.
describe('submitOfflineLateEntry refuses a held desk payment from a caller who may not record money', () => {
  const base = {
    showId: 'show-1',
    showFeeInfo: { preEntryFee: '25', dayOfShowFee: '35', startDate: '2026-07-01' },
    classes: [{ id: 'class-1' }],
    classSelections: [
      { dogId: 'dog-1', trialId: 'trial-1', selectedClasses: [{ classId: 'class-1' }] },
    ],
    handlerAssignments: {},
    canRecordDeskPayment: false,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([
    ['group_payment', {}],
    ['secretary_paid', { receivedMethod: 'cash' as const }],
  ] as const)('%s: nothing is written, plain words', async (paymentMethod, paymentDetails) => {
    const failure = await submitOfflineLateEntry({ ...base, paymentMethod, paymentDetails }).catch(
      (error: unknown) => error
    );

    expect(createEntryMock).not.toHaveBeenCalled();
    expect(upsertAssignedArmbandMock).not.toHaveBeenCalled();
    expect(entrySubmitErrorMessage(failure, 'organizerSubmit')).toBe(
      DESK_PAYMENT_NOT_ALLOWED_MESSAGE
    );
  });
});
