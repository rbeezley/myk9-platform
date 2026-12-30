import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { OperatorAlertsSection } from './OperatorAlertsSection';
import type { OperatorAlert } from '@/features/admin-system-health/operatorAlertsTypes';
import { useRefundRequests } from '@/features/admin-system-health/useRefundRequests';
import {
  useOperatorAlerts,
  useResolveOperatorAlert,
} from '@/features/admin-system-health/useOperatorAlerts';

vi.mock('@/features/admin-system-health/useOperatorAlerts', () => ({
  useOperatorAlerts: vi.fn(),
  useResolveOperatorAlert: vi.fn(),
  OPERATOR_ALERTS_QUERY_KEY: ['admin', 'system-health', 'operator-alerts'],
}));

vi.mock('@/features/admin-system-health/useRefundRequests', () => ({
  useRefundRequests: vi.fn(),
}));

function alert(id: string, title = `Alert ${id}`): OperatorAlert {
  return {
    id,
    createdAt: '2026-12-29T12:00:00Z',
    source: 'stripe-webhook',
    severity: 'error',
    title,
    detail: null,
    dedupeKey: id,
    resolvedAt: null,
    resolvedBy: null,
  };
}

function mockAlerts(data: OperatorAlert[] | undefined, state: Partial<Query> = {}) {
  vi.mocked(useOperatorAlerts).mockReturnValue({
    data,
    isLoading: false,
    isFetching: false,
    error: null,
    ...state,
  } as Query);
}

type Query = ReturnType<typeof useOperatorAlerts>;

const open = (route: string) => render(<OperatorAlertsSection />, { initialRoute: route });
const current = () => document.querySelector('[aria-current="true"]');
const CLEARED = 'The alert you opened has already been cleared.';

describe('OperatorAlertsSection opened from a dashboard link (MYK9-3743)', () => {
  const scrolled: Element[] = [];

  beforeEach(() => {
    scrolled.length = 0;
    Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
      scrolled.push(this);
    };
    vi.mocked(useRefundRequests).mockReturnValue({
      data: [],
      dataUpdatedAt: Date.now(),
      error: null,
    } as unknown as ReturnType<typeof useRefundRequests>);
    vi.mocked(useResolveOperatorAlert).mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof useResolveOperatorAlert>);
  });

  it('focuses and scrolls to the linked alert', () => {
    mockAlerts([alert('a'), alert('b')]);
    open('/admin/health?alert=b');

    expect(current()).toHaveTextContent('Alert b');
    expect(current()).toHaveFocus();
    expect(scrolled).toContain(current());
  });

  it('opens the group holding the linked occurrence and shows types past the cap', () => {
    const others = ['1', '2', '3', '4', '5'].map(id => alert(id));
    mockAlerts([...others, alert('x', 'Repeated'), alert('y', 'Repeated')]);
    open('/admin/health?alert=y');

    expect(screen.getByRole('button', { name: /Hide 2 occurrences/ })).toBeInTheDocument();
    expect(current()).toHaveFocus();
  });

  it('says so when the alert has already been cleared', () => {
    mockAlerts([alert('a')]);
    open('/admin/health?alert=gone');

    expect(screen.getByRole('status')).toHaveTextContent(CLEARED);
    expect(screen.getByRole('status')).toHaveFocus();
    expect(current()).toBeNull();
  });

  it('does not call it cleared while a read is still in flight', () => {
    mockAlerts([alert('a')], { isFetching: true });
    open('/admin/health?alert=new');

    expect(screen.queryByText(CLEARED)).toBeNull();
  });

  it('does not call it cleared when the read failed', () => {
    mockAlerts(undefined, { error: new Error('denied') });
    open('/admin/health?alert=a');

    expect(screen.queryByText(CLEARED)).toBeNull();
    expect(document.getElementById('unresolved-alerts')).toHaveFocus();
  });

  it('goes to the list itself for #unresolved-alerts', () => {
    mockAlerts([alert('a')]);
    open('/admin/health#unresolved-alerts');

    expect(document.getElementById('unresolved-alerts')).toHaveFocus();
  });

  it('does not move focus on a plain visit', () => {
    mockAlerts([alert('a')]);
    open('/admin/health');

    expect(document.body).toHaveFocus();
    expect(scrolled).toHaveLength(0);
  });

  it('keeps the cleared notice through a poll and takes focus only once', () => {
    mockAlerts([alert('a')]);
    const { rerender } = open('/admin/health?alert=gone');
    const notice = screen.getByRole('status');
    screen.getByRole('button', { name: 'Resolve' }).focus();

    mockAlerts([alert('a')], { isFetching: true });
    rerender(<OperatorAlertsSection />);
    mockAlerts([alert('a')]);
    rerender(<OperatorAlertsSection />);

    expect(screen.getByRole('status')).toBe(notice);
    expect(notice).not.toHaveFocus();
    expect(scrolled).toHaveLength(1);
  });

  it('shows the failure, not a cached match, when a refresh failed', () => {
    mockAlerts([alert('a')], { error: new Error('offline') });
    open('/admin/health?alert=a');

    expect(document.getElementById('unresolved-alerts')).toHaveFocus();
  });

  it('does not jump again when a failed read is retried', () => {
    mockAlerts(undefined, { error: new Error('denied') });
    const { rerender } = open('/admin/health?alert=a');

    mockAlerts(undefined, { isLoading: true, isFetching: true });
    rerender(<OperatorAlertsSection />);
    mockAlerts(undefined, { error: new Error('denied') });
    rerender(<OperatorAlertsSection />);

    expect(scrolled).toHaveLength(1);
  });

  it('does not jump to the section when a refresh fails after the alert was reached', () => {
    mockAlerts([alert('a')]);
    const { rerender } = open('/admin/health?alert=a');

    mockAlerts([alert('a')], { error: new Error('offline') });
    rerender(<OperatorAlertsSection />);

    expect(scrolled).toHaveLength(1);
  });

  it('explains when the refresh drops an alert that only a cached list held', () => {
    mockAlerts([alert('a'), alert('b')], { isFetching: true });
    const { rerender } = open('/admin/health?alert=b');

    mockAlerts([alert('a')]);
    rerender(<OperatorAlertsSection />);

    expect(screen.getByRole('status')).toHaveTextContent(CLEARED);
  });

  it('does not call an alert already cleared when the admin resolves it here', async () => {
    mockAlerts([alert('a'), alert('b')]);
    const { rerender, user } = open('/admin/health?alert=a');

    await user.click(within(current() as HTMLElement).getByRole('button', { name: 'Resolve' }));
    mockAlerts([alert('b')]);
    rerender(<OperatorAlertsSection />);

    expect(screen.queryByText(CLEARED)).toBeNull();
  });

  it('names the alert on a linked occurrence, not only on its group header', () => {
    mockAlerts([alert('x', 'Repeated'), alert('y', 'Repeated')]);
    open('/admin/health?alert=y');

    expect(current()).toHaveTextContent('Repeated');
    expect(current()).toHaveTextContent('stripe-webhook');
    expect(current()).toHaveTextContent('Error');
  });
});
