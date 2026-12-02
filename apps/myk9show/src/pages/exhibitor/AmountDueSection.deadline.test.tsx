import { describe, expect, it, vi, afterEach } from 'vitest';
import { act } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';
import { AmountDueSection } from './AmountDueSection';
import {
  mapEntryRowToBalanceSource,
  summarizeEntryBalances,
  type EntryBalanceRawRow,
} from '@/features/payments/entryBalanceSummary';

// 5:00 PM CST Dec 19 2026 is 23:00Z.
function summaryFor(closeTime: string | undefined) {
  const row: EntryBalanceRawRow = {
    id: 'entry-1',
    show_id: 'show-1',
    entry_fee: 25,
    payment_status: 'pending',
    payment_method: 'online',
    entry_status: 'accepted',
    show: {
      id: 'show-1',
      name: 'Winter Trial',
      start_date: '2026-12-20T00:00:00+00:00',
      entry_close_date: '2026-12-19T00:00:00+00:00',
      ...(closeTime ? { entry_close_time: closeTime } : {}),
      trials: [{ id: 't1', date: '2026-12-20', timezone: 'America/Chicago' }],
    },
  };
  return summarizeEntryBalances([mapEntryRowToBalanceSource(row)], new Date());
}

afterEach(() => {
  vi.useRealTimers();
});

describe('AmountDueSection pay-by line with a closing time', () => {
  it('prints the time at 4:59 PM and drops the line at 5:01 PM without remount', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    render(<AmountDueSection summary={summaryFor('17:00')} isLoading={false} isError={false} />);
    expect(
      screen.getByText('Winter Trial - pay by December 19 at 5:00 PM CST')
    ).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(3 * 60 * 1000);
    });
    expect(screen.queryByText(/pay by/i)).not.toBeInTheDocument();
    expect(screen.getByText('Winter Trial')).toBeInTheDocument();
  });

  it('prints 11:59 PM for a 23:59 close', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    render(<AmountDueSection summary={summaryFor('23:59')} isLoading={false} isError={false} />);
    expect(
      screen.getByText('Winter Trial - pay by December 19 at 11:59 PM CST')
    ).toBeInTheDocument();
  });

  it('keeps the old wording when the row stores no time', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T22:59:00Z'));
    render(<AmountDueSection summary={summaryFor(undefined)} isLoading={false} isError={false} />);
    expect(screen.getByText('Winter Trial - pay by Dec 19')).toBeInTheDocument();
  });
});
