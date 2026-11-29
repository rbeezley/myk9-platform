import { fromAny } from '@total-typescript/shoehorn';
import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { normalizeEntryManagementCockpitParams } from '@/components/entries/management/entryManagementCockpitParams';
import { getShowPaymentDueHref } from '@/features/entry-operations/entryAttentionRoutes';
import type { SecretaryEntry } from '@/services/database/entries';
import { closedOpenLinesFrom } from '@/features/show-workbench/showCloseNotes';
import { buildFinishList } from '../finishList';
import { calculateResultsRowsLeft } from '../fromResultsRows';
import type { PaymentDueRead } from '../paymentDue';
import { countPaymentDueForms, useCloseoutPaymentDue } from '../useCloseoutPaymentDue';
import type { FlaggedPullsEntriesQuery } from '../useCloseoutFlaggedPulls';

const PAYMENT_DUE_HREF = '/shows/show-1/entries?mode=review&attention=accepted&payment=pending';

/** One entry on entry form `form`, as `getEntriesForShow` returns it. */
function entry(
  id: string,
  form: string,
  overrides: { entry_status?: string; payment_status?: string } = {}
): SecretaryEntry {
  const paymentStatus = overrides.payment_status ?? 'pending';
  return fromAny<SecretaryEntry, unknown>({
    id,
    show_id: 'show-1',
    dog_id: `dog-${id}`,
    class_id: 'class-1',
    entry_fee: 30,
    entry_status: overrides.entry_status ?? 'accepted',
    payment_status: paymentStatus,
    registration_id: form,
    // The form's payment record (`enrollments`), as `loadSecretaryEnrollmentsMap` joins it.
    registration: {
      id: form,
      payment_status: paymentStatus,
      total_amount: 3000,
      paid_amount: paymentStatus === 'paid' ? 3000 : 0,
    },
    submitted_at: '2026-11-01T12:00:00Z',
  });
}

function itemFor(paymentDue: PaymentDueRead) {
  const left = calculateResultsRowsLeft([], [{ id: 't1', registry_id: 'AKC' }], {
    submissions: null,
    paymentDue,
  });
  return {
    left,
    item: buildFinishList('show-1', left).find(candidate => candidate.key === 'payment-due'),
  };
}

describe('MYK9-2552: entry forms that still owe money', () => {
  it("counts the Entries list's Payment due forms, each form once", () => {
    const entries = [
      entry('e1', 'form-1'),
      entry('e2', 'form-1'),
      entry('e3', 'form-2'),
      entry('e4', 'form-3'),
      entry('paid', 'form-paid', { payment_status: 'paid' }),
      // Not accepted yet: Needs review, not Payment due.
      entry('review', 'form-review', { entry_status: 'pending' }),
    ];
    expect(countPaymentDueForms(entries)).toBe(3);
    expect(countPaymentDueForms([])).toBe(0);
  });

  // Codex review of 75d289b1a: offline, the enrollments read comes back empty while the entries
  // read succeeds, so a form's payment record is missing. That is unknown, never "nothing owed".
  it('is unknown when a form has no payment record in the read', () => {
    const missingRecord = fromAny<SecretaryEntry, unknown>({
      ...entry('paid-but-unread', 'form-unread', { payment_status: 'paid' }),
      registration: null,
    });
    expect(countPaymentDueForms([entry('e1', 'form-1'), missingRecord])).toBe('unknown');
  });

  it('links to the Entries list filtered to exactly the Payment due forms of the whole show', () => {
    const href = getShowPaymentDueHref('show-1');
    expect(href).toBe(PAYMENT_DUE_HREF);
    const { state } = normalizeEntryManagementCockpitParams(
      new URLSearchParams(href.split('?')[1])
    );
    expect(state).toMatchObject({
      tab: 'registrations',
      queues: ['payment-due'],
      trialIds: [],
      classIds: [],
      search: '',
    });
  });

  it('lists the forms that owe money on the Finish list, linked to them', () => {
    const { left, item } = itemFor({ status: 'read', formCount: 3 });
    expect(item).toEqual({
      key: 'payment-due',
      state: 'open',
      label: '3 entry forms still owe money',
      href: PAYMENT_DUE_HREF,
      opensClassList: false,
    });
    expect(left.concernItems).toContainEqual({
      kind: 'payment-due',
      text: '3 entry forms still owe money.',
    });
    expect(closedOpenLinesFrom(left.lines)).toContainEqual({ key: 'payment-due', count: 3 });
  });

  it('says one form in the singular', () => {
    expect(itemFor({ status: 'read', formCount: 1 }).item?.label).toBe(
      '1 entry form still owes money'
    );
  });

  it('is not listed, raised or recorded when no form owes money', () => {
    const { left, item } = itemFor({ status: 'read', formCount: 0 });
    expect(item).toBeUndefined();
    expect(left.concernItems.map(concern => concern.kind)).not.toContain('payment-due');
    expect(closedOpenLinesFrom(left.lines).map(line => line.key)).not.toContain('payment-due');
  });

  it('says it could not check, with no count and no link, when payments were not read', () => {
    const { left, item } = itemFor({ status: 'failed' });
    expect(item).toEqual({
      key: 'payment-due',
      state: 'unknown',
      label: 'Could not check payments',
      href: null,
      opensClassList: false,
    });
    const line = left.lines.find(candidate => candidate.kind === 'payment-due');
    expect(line).toMatchObject({ count: null, open: null });
    expect(left.concernItems).toContainEqual({
      kind: 'payment-due',
      text: 'Payments could not be checked, so whether money is still owed is unknown.',
    });
    expect(closedOpenLinesFrom(left.lines)).toContainEqual({ key: 'payment-due', count: null });
  });

  it('adds no line when the caller does not read payments', () => {
    const left = calculateResultsRowsLeft([], [], { submissions: null });
    expect(left.lines.map(line => line.kind)).not.toContain('payment-due');
  });
});

describe('useCloseoutPaymentDue', () => {
  const query = (overrides: Partial<FlaggedPullsEntriesQuery>): FlaggedPullsEntriesQuery => ({
    data: undefined,
    isError: false,
    isLoading: false,
    failureCount: 0,
    refetch: vi.fn(),
    ...overrides,
  });

  it('counts from the read it is given', () => {
    const { result } = renderHook(() =>
      useCloseoutPaymentDue(query({ data: [entry('e1', 'form-1'), entry('e2', 'form-2')] }))
    );
    expect(result.current).toEqual({ status: 'read', formCount: 2 });
  });

  it('is loading before the first read', () => {
    const { result } = renderHook(() => useCloseoutPaymentDue(query({ isLoading: true })));
    expect(result.current).toEqual({ status: 'loading' });
  });

  it('is failed when the entries read succeeded but a payment record did not load', () => {
    const missingRecord = fromAny<SecretaryEntry, unknown>({
      ...entry('e1', 'form-1'),
      registration: null,
    });
    const { result } = renderHook(() => useCloseoutPaymentDue(query({ data: [missingRecord] })));
    expect(result.current).toEqual({ status: 'failed' });
  });

  it('is failed, never a count from stale rows, when the latest read did not succeed', () => {
    const cached = [entry('e1', 'form-1')];
    expect(
      renderHook(() => useCloseoutPaymentDue(query({ data: cached, isError: true }))).result.current
    ).toEqual({ status: 'failed' });
    expect(
      renderHook(() => useCloseoutPaymentDue(query({ data: cached, failureCount: 1 }))).result
        .current
    ).toEqual({ status: 'failed' });
    expect(renderHook(() => useCloseoutPaymentDue(query({}))).result.current).toEqual({
      status: 'failed',
    });
  });
});
