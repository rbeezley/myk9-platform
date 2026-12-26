import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PendingMutation } from '@myk9/replication';

const mocks = vi.hoisted(() => ({
  pending: [] as unknown[],
  failed: [] as unknown[],
  readFails: false,
  owner: 'sec-a' as string | null,
  queueMutationAsOwner: vi.fn(),
}));

vi.mock('@myk9/replication', async importOriginal => ({
  ...(await importOriginal<typeof import('@myk9/replication')>()),
  databaseManager: {
    getDatabase: vi.fn(async () => {
      if (mocks.readFails) throw new Error('IndexedDB blocked');
      return {
        transaction: () => ({
          objectStore: (name: string) => ({
            getAll: async () => (name === 'failed_mutations' ? mocks.failed : mocks.pending),
          }),
          done: Promise.resolve(),
        }),
      };
    }),
  },
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: {
    readPersistedOwner: () => mocks.owner,
    queueMutationAsOwner: mocks.queueMutationAsOwner,
  },
}));

import {
  queueDeskPayment,
  readDeskLedgerHold,
  readDeskPaymentsOnDevice,
  withDeskLedgerLock,
} from '../deskPaymentDevice';

function queued(overrides: Partial<PendingMutation> = {}): PendingMutation {
  return {
    id: 'm-1',
    authUserId: 'sec-a',
    tableName: 'show_payments',
    operation: 'INSERT',
    rowId: 'pay-1',
    data: {
      p_enrollment_id: 'form-1',
      p_kind: 'payment',
      p_amount: 25,
      p_method: 'check',
      p_received_on: '2026-12-26',
      p_reference: '1042',
      p_client_payment_id: 'pay-1',
    },
    rpc: { name: 'record_enrollment_payment' },
    timestamp: 1,
    retries: 0,
    status: 'pending',
    ...overrides,
  } as PendingMutation;
}

/** MYK9-2479: what the device holds, every account, read once and never from the live session. */
describe('desk payments on this device', () => {
  beforeEach(() => {
    mocks.pending = [];
    mocks.failed = [];
    mocks.readFails = false;
    mocks.owner = 'sec-a';
    mocks.queueMutationAsOwner.mockReset().mockResolvedValue('m-1');
  });

  it('lists waiting, refused and stopped payments with their owner, ignoring other writes', async () => {
    mocks.pending = [queued(), queued({ id: 'x', tableName: 'entries', rpc: undefined })];
    mocks.failed = [
      queued({ id: 'm-2', failureKind: 'permanent', errorCode: '22023', status: 'failed' }),
      queued({ id: 'm-3', failureKind: 'authorization', errorCode: '42501', status: 'failed' }),
    ];

    const payments = await readDeskPaymentsOnDevice();

    expect(payments.map(p => [p.mutationId, p.state])).toEqual([
      ['m-1', 'waiting'],
      ['m-2', 'refused'],
      ['m-3', 'stopped'],
    ]);
    expect(payments[0]).toMatchObject({
      enrollmentId: 'form-1',
      ownerId: 'sec-a',
      amount: 25,
      method: 'check',
      reference: '1042',
    });
  });

  it('holds a form for its own, another account, or an unreadable device', async () => {
    await expect(readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] })).resolves.toBeNull();

    mocks.pending = [queued()];
    await expect(readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] })).resolves.toBe('own');
    await expect(readDeskLedgerHold({ enrollmentId: 'form-2', entryIds: [] })).resolves.toBeNull();

    mocks.failed = [queued({ id: 'm-2', authUserId: 'sec-b', status: 'failed' })];
    await expect(readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] })).resolves.toBe(
      'other-account'
    );

    mocks.owner = null;
    mocks.failed = [];
    await expect(readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] })).resolves.toBe(
      'other-account'
    );

    mocks.readFails = true;
    await expect(readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: [] })).resolves.toBe(
      'unknown'
    );
  });

  it('queues the exact RPC arguments under the client payment id, for the captured account', async () => {
    await queueDeskPayment({
      ownerId: 'sec-a',
      form: { enrollmentId: 'form-1', entryIds: ['entry-1'] },
      showId: 'show-1',
      payment: {
        kind: 'payment',
        method: 'cash',
        amount: 25,
        receivedOn: '2026-12-26',
        reference: null,
        clientPaymentId: 'pay-1',
      },
    });

    expect(mocks.queueMutationAsOwner).toHaveBeenCalledWith('sec-a', {
      tableName: 'show_payments',
      operation: 'INSERT',
      rowId: 'pay-1',
      data: {
        p_enrollment_id: 'form-1',
        p_kind: 'payment',
        p_amount: 25,
        p_method: 'cash',
        p_received_on: '2026-12-26',
        p_reference: null,
        p_client_payment_id: 'pay-1',
      },
      rpc: { name: 'record_enrollment_payment' },
      showId: 'show-1',
    });
  });

  it('runs one ledger action at a time per form', async () => {
    const order: string[] = [];
    let release!: () => void;
    const first = withDeskLedgerLock({ enrollmentId: 'form-1', entryIds: [] }, async () => {
      order.push('first start');
      await new Promise<void>(resolve => (release = resolve));
      order.push('first end');
    });
    const second = withDeskLedgerLock({ enrollmentId: 'form-1', entryIds: [] }, async () => {
      order.push('second');
    });
    await Promise.resolve();
    await Promise.resolve();
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first start', 'first end', 'second']);
  });

  describe('a late entry saved on this device before it had a form (MYK9-2481)', () => {
    const entryPayment = (overrides: Partial<PendingMutation> = {}) =>
      queued({
        data: {
          p_entry_id: 'late-1',
          p_amount: 20,
          p_method: 'cash',
          p_received_on: '2026-12-26',
          p_reference: null,
          p_client_payment_id: 'pay-1',
        },
        rpc: { name: 'record_entry_form_payment' },
        ...overrides,
      });

    it('queues the payment named by its entry, behind every unsent write of that entry', async () => {
      mocks.pending = [
        queued({ id: 'entry-insert', tableName: 'entries', rowId: 'late-1', rpc: undefined }),
        // Another account's write of the same entry holds it too; another entry's does not.
        queued({
          id: 'entry-update',
          authUserId: 'sec-b',
          tableName: 'entries',
          rowId: 'late-1',
          rpc: undefined,
        }),
        queued({ id: 'other-entry', tableName: 'entries', rowId: 'late-2', rpc: undefined }),
      ];
      mocks.failed = [
        queued({ id: 'entry-stopped', tableName: 'entries', rowId: 'late-1', rpc: undefined }),
      ];

      await queueDeskPayment({
        ownerId: 'sec-a',
        form: { enrollmentId: '', entryIds: ['late-1'] },
        showId: 'show-1',
        payment: {
          kind: 'payment',
          method: 'check',
          amount: 20,
          receivedOn: '2026-12-26',
          reference: ' 1042 ',
          clientPaymentId: 'pay-1',
        },
      });

      expect(mocks.queueMutationAsOwner).toHaveBeenCalledWith('sec-a', {
        tableName: 'show_payments',
        operation: 'INSERT',
        rowId: 'pay-1',
        data: {
          p_entry_id: 'late-1',
          p_amount: 20,
          p_method: 'check',
          p_received_on: '2026-12-26',
          p_reference: '1042',
          p_client_payment_id: 'pay-1',
        },
        rpc: { name: 'record_entry_form_payment' },
        dependsOn: ['entry-insert', 'entry-update', 'entry-stopped'],
        showId: 'show-1',
      });
    });

    it('reads its entry, and says when the entry it waits on stopped', async () => {
      mocks.pending = [
        entryPayment({ dependsOn: ['entry-stopped'] }),
        entryPayment({ id: 'm-2', rowId: 'pay-2', dependsOn: ['entry-waiting'] }),
      ];
      mocks.failed = [
        queued({ id: 'entry-stopped', tableName: 'entries', rowId: 'late-1', rpc: undefined }),
      ];

      const payments = await readDeskPaymentsOnDevice();

      expect(payments.map(p => [p.entryId, p.enrollmentId, p.state, p.entryNotSaved])).toEqual([
        ['late-1', '', 'waiting', true],
        ['late-1', '', 'waiting', false],
      ]);
    });

    it('says the entry is not saved when the entry waits on a write that stopped', async () => {
      mocks.pending = [
        entryPayment({ dependsOn: ['entry-insert'] }),
        queued({
          id: 'entry-insert',
          tableName: 'entries',
          rowId: 'late-1',
          rpc: undefined,
          dependsOn: ['waiver-1'],
        }),
      ];
      mocks.failed = [queued({ id: 'waiver-1', tableName: 'show_waivers', rpc: undefined })];

      const payments = await readDeskPaymentsOnDevice();

      expect(payments.map(p => [p.state, p.entryNotSaved])).toEqual([['waiting', true]]);
    });

    it('holds the form the entry joined, found by its entries', async () => {
      mocks.pending = [entryPayment()];

      await expect(
        readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: ['late-1', 'entry-2'] })
      ).resolves.toBe('own');
      await expect(
        readDeskLedgerHold({ enrollmentId: 'form-1', entryIds: ['entry-2'] })
      ).resolves.toBeNull();
    });

    it('shares a lock between the entry and the form it joined', async () => {
      const order: string[] = [];
      let release!: () => void;
      const onEntry = withDeskLedgerLock({ enrollmentId: '', entryIds: ['late-1'] }, async () => {
        order.push('entry start');
        await new Promise<void>(resolve => (release = resolve));
        order.push('entry end');
      });
      const onForm = withDeskLedgerLock(
        { enrollmentId: 'form-1', entryIds: ['late-1', 'entry-2'] },
        async () => {
          order.push('form');
        }
      );
      for (let i = 0; i < 5; i++) await Promise.resolve();
      release();
      await Promise.all([onEntry, onForm]);
      expect(order).toEqual(['entry start', 'entry end', 'form']);
    });
  });
});
