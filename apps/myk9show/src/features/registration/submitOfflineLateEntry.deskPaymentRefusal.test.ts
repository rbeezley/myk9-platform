import { beforeEach, describe, expect, it, vi } from 'vitest';
import { submitOfflineLateEntry } from './submitOfflineLateEntry';
import {
  DESK_PAYMENT_NOT_ALLOWED_MESSAGE,
  PlainEntryError,
  entrySubmitErrorMessage,
} from './entrySubmitErrorCopy';

const { createEntryMock, upsertAssignedArmbandMock, getShowByIdMock } = vi.hoisted(() => ({
  createEntryMock: vi.fn(),
  upsertAssignedArmbandMock: vi.fn(),
  getShowByIdMock: vi.fn(),
}));

// The first device read after the check: reaching it proves the check let the entry through.
const PAST_THE_CHECK = new Error('reached the first device read');

// The refusal happens before any device read; the first read is a sentinel so a submit that
// gets past the check is distinguishable from a refusal.
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { createEntry: createEntryMock },
  replicatedArmbandsTable: {
    upsertAssignedArmband: upsertAssignedArmbandMock,
    getByShow: vi.fn().mockResolvedValue([]),
  },
  replicatedDogRegistrationsTable: {},
  replicatedDogsTable: {},
  replicatedShowsTable: { getShowById: getShowByIdMock },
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
    getShowByIdMock.mockRejectedValue(PAST_THE_CHECK);
  });

  it.each([
    ['group_payment', {}],
    ['secretary_paid', { receivedMethod: 'cash' as const }],
  ] as const)('%s: nothing is written, plain words', async (paymentMethod, paymentDetails) => {
    const failure = await submitOfflineLateEntry({ ...base, paymentMethod, paymentDetails }).catch(
      (error: unknown) => error
    );

    expect(failure).toBeInstanceOf(PlainEntryError);
    expect(createEntryMock).not.toHaveBeenCalled();
    expect(getShowByIdMock).not.toHaveBeenCalled();
    expect(upsertAssignedArmbandMock).not.toHaveBeenCalled();
    expect(entrySubmitErrorMessage(failure, 'organizerSubmit')).toBe(
      DESK_PAYMENT_NOT_ALLOWED_MESSAGE
    );
  });

  it.each([true, undefined])('canRecordDeskPayment %s proceeds past the check', async can => {
    const failure = await submitOfflineLateEntry({
      ...base,
      canRecordDeskPayment: can,
      paymentMethod: 'group_payment',
      paymentDetails: {},
    }).catch((error: unknown) => error);

    expect(failure).toBe(PAST_THE_CHECK);
    expect(getShowByIdMock).toHaveBeenCalledTimes(1);
  });

  it('a $0 desk entry from a caller who may not record money proceeds', async () => {
    const failure = await submitOfflineLateEntry({
      ...base,
      showFeeInfo: { preEntryFee: '0', dayOfShowFee: '0', startDate: '2026-07-01' },
      paymentMethod: 'group_payment',
      paymentDetails: {},
    }).catch((error: unknown) => error);

    expect(failure).toBe(PAST_THE_CHECK);
  });
});
