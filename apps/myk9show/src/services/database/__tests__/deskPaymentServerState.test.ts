import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  calls: [] as { table: string; ids: string[]; from: number }[],
  pages: {} as Record<string, unknown[][]>,
}));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        let ids: string[] = [];
        const query = {
          in: (_column: string, values: string[]) => {
            ids = values;
            return query;
          },
          order: () => query,
          range: async (from: number) => {
            mocks.calls.push({ table, ids, from });
            const pages = mocks.pages[table] ?? [];
            return { data: pages.shift() ?? [], error: null };
          },
        };
        return query;
      },
    }),
  },
}));

import { enrollmentsOfClientPayments, readEnrollmentsMoney } from '../deskPaymentServerState';

describe('desk payment server reads (MYK9-2479)', () => {
  beforeEach(() => {
    mocks.calls = [];
    mocks.pages = {};
  });

  it('asks in bounded id lists and reads past a full page', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `pay-${i}`);
    const full = Array.from({ length: 1000 }, () => ({ enrollment_id: 'form-1' }));
    mocks.pages.show_payments = [
      full,
      [{ enrollment_id: 'form-2' }],
      [{ enrollment_id: 'form-3' }],
    ];

    await expect(enrollmentsOfClientPayments(ids)).resolves.toEqual(['form-1', 'form-2', 'form-3']);
    expect(mocks.calls.map(c => [c.ids.length, c.from])).toEqual([
      [100, 0],
      [100, 1000],
      [50, 0],
    ]);
  });

  it("puts each entry's status under its form", async () => {
    mocks.pages.enrollments = [[{ id: 'form-1', payment_status: 'paid', paid_amount: 50 }]];
    mocks.pages.entries = [
      [
        { id: 'entry-1', registration_id: 'form-1', payment_status: 'paid' },
        { id: 'entry-2', registration_id: 'form-1', payment_status: null },
      ],
    ];
    const money = await readEnrollmentsMoney(['form-1']);
    expect(money.get('form-1')?.entries).toEqual([{ id: 'entry-1', payment_status: 'paid' }]);
  });

  it('reads nothing for no ids', async () => {
    await expect(enrollmentsOfClientPayments([])).resolves.toEqual([]);
    expect(mocks.calls).toEqual([]);
  });
});
