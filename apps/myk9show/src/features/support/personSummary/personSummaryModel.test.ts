import { describe, expect, it } from 'vitest';
import { toFormMoneyRow, type FormMoneyRow } from '@/features/financial/formMoney';
import type { SupportTicket } from '../supportTickets';
import {
  collectClientErrors,
  groupEntriesByShow,
  limitShows,
  summarizePersonMoney,
} from './personSummaryModel';

const form = (overrides: Record<string, unknown>): FormMoneyRow =>
  toFormMoneyRow({
    form_id: 'f',
    confirmation_number: null,
    payer_id: 'p1',
    payer_name: 'Pat',
    payment_status: null,
    payment_method: null,
    entry_ids: [],
    owed_cents: 0,
    desk_paid_cents: 0,
    desk_refunded_cents: 0,
    desk_cash_cents: 0,
    desk_check_cents: 0,
    desk_no_method_cents: 0,
    card_collected_cents: 0,
    card_refunded_cents: 0,
    card_order_refunded_cents: 0,
    card_held_cents: 0,
    club_refunded_cents: 0,
    marked_paid_online: false,
    outstanding_cents: 0,
    ...overrides,
  } as never);

describe('groupEntriesByShow', () => {
  it('groups by show, newest show first, with a count per status', () => {
    const groups = groupEntriesByShow(
      [
        { id: 'e1', showId: 'a', entryStatus: 'confirmed', paymentStatus: null },
        { id: 'e2', showId: 'a', entryStatus: 'withdrawn', paymentStatus: null },
        { id: 'e3', showId: 'a', entryStatus: 'confirmed', paymentStatus: null },
        { id: 'e4', showId: 'b', entryStatus: null, paymentStatus: null },
      ],
      [
        { id: 'a', name: 'Spring', startDate: '2026-03-01' },
        { id: 'b', name: 'Fall', startDate: '2026-10-01' },
      ]
    );
    expect(groups.map(group => group.show.name)).toEqual(['Fall', 'Spring']);
    expect(groups[1]).toMatchObject({
      entryCount: 3,
      statusCounts: [
        { status: 'confirmed', count: 2 },
        { status: 'withdrawn', count: 1 },
      ],
    });
    expect(groups[0]?.statusCounts).toEqual([{ status: 'unknown', count: 1 }]);
  });

  it('lists a show with only an enrollment left, with no active entries', () => {
    const groups = groupEntriesByShow([], [{ id: 'a', name: 'Spring', startDate: null }], ['a']);
    expect(groups).toEqual([
      { show: { id: 'a', name: 'Spring', startDate: null }, entryCount: 0, statusCounts: [] },
    ]);
  });

  it('keeps an entry whose show was not read, labelled as unknown', () => {
    const [group] = groupEntriesByShow(
      [{ id: 'e1', showId: 'gone', entryStatus: 'confirmed', paymentStatus: null }],
      []
    );
    expect(group?.show).toEqual({ id: 'gone', name: 'Unknown show', startDate: null });
  });
});

describe('summarizePersonMoney', () => {
  it("sums only the forms this person pays for, with the report's own arithmetic", () => {
    const summary = summarizePersonMoney(
      [
        [
          form({ payer_id: 'p1', desk_paid_cents: 6000, desk_refunded_cents: 1500 }),
          form({ payer_id: 'someone-else', desk_paid_cents: 9999 }),
        ],
        // The club paid $5 of this one back itself (MYK9-2303): still money this person got back.
        [
          form({
            payer_id: 'p1',
            card_collected_cents: 2500,
            club_refunded_cents: 500,
            outstanding_cents: 1000,
          }),
        ],
      ],
      'p1'
    );
    expect(summary).toEqual({
      forms: 2,
      collected: 85,
      refunded: 20,
      net: 65,
      outstanding: 10,
    });
  });

  it('is zero for a person with no forms (a read that succeeded, not a failure)', () => {
    expect(summarizePersonMoney([[form({ payer_id: 'x' })]], 'p1').forms).toBe(0);
  });
});

describe('collectClientErrors', () => {
  it('lists every ticket error newest first, tagged with its ticket', () => {
    const ticket = (id: string, timestamps: string[]) =>
      ({
        id,
        diagnostics: {
          clientErrors: timestamps.map(timestamp => ({ message: `err ${timestamp}`, timestamp })),
        },
      }) as unknown as SupportTicket;
    const errors = collectClientErrors([
      ticket('t1', ['2026-01-01T00:00:00Z']),
      ticket('t2', ['2026-03-01T00:00:00Z', '2026-02-01T00:00:00Z']),
    ]);
    expect(errors.map(error => [error.ticketId, error.timestamp.slice(0, 7)])).toEqual([
      ['t2', '2026-03'],
      ['t2', '2026-02'],
      ['t1', '2026-01'],
    ]);
  });
});

describe('limitShows', () => {
  it('reads the newest few and says how many were left out', () => {
    const groups = Array.from({ length: 9 }, (_, i) => ({
      show: { id: `s${i}`, name: `S${i}`, startDate: null },
      entryCount: 1,
      statusCounts: [],
    }));
    const { shows, omitted } = limitShows(groups);
    expect(shows).toHaveLength(6);
    expect(omitted).toBe(3);
  });
});
