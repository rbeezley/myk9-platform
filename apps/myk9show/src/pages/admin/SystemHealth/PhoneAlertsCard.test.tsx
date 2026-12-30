import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { createChainableQuery, mockSupabase } from '@/test/mocks/supabase';
import { useConfirmTestFromLink } from '@/features/admin-system-health/useOperatorPageTest';
import { PhoneAlertsCard } from './PhoneAlertsCard';

const NOW = Date.parse('2026-11-29T17:05:00Z');

/** The card the way SystemHealthPage mounts it: confirmation handled by the page. */
function Board({ now = NOW }: { now?: number }) {
  const confirmation = useConfirmTestFromLink();
  return <PhoneAlertsCard now={now} confirmation={confirmation} />;
}

/** What operator_page_tests answers for "Last confirmed": the caller's confirmations. */
let confirmations: Array<{ confirmed_at: string }> = [];

const confirmCalls = () =>
  mockSupabase.rpc.mock.calls.filter(([name]) => name === 'confirm_operator_page_test');

beforeEach(() => {
  confirmations = [];
  mockSupabase.functions.invoke.mockReset();
  mockSupabase.from.mockImplementation((table: string) =>
    createChainableQuery({
      data: table === 'operator_page_tests' ? [...confirmations] : [],
      error: null,
    })
  );
  mockSupabase.rpc.mockImplementation((name: string) => {
    if (name === 'confirm_operator_page_test') {
      confirmations = [{ confirmed_at: '2026-11-29T17:00:00Z' }];
    }
    return createChainableQuery({ data: null, error: null });
  });
});

describe('PhoneAlertsCard: the test button', () => {
  it('sends a test to the caller and reports how many devices took it', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { mode: 'test', outcome: 'sent', sent: 2, devices: 2 },
      error: null,
    });
    const { user } = render(<Board />, { initialRoute: '/admin/health' });

    await user.click(screen.getByRole('button', { name: 'Send a test alert to my phone' }));

    expect(await screen.findByTestId('page-test-outcome')).toHaveTextContent('Sent to 2 devices');
    expect(mockSupabase.functions.invoke).toHaveBeenCalledWith('page-operator', {
      body: { mode: 'test' },
    });
  });

  it('says no device is set up and links to the Account alerts section', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { mode: 'test', outcome: 'no_device', sent: 0, devices: 0 },
      error: null,
    });
    const { user } = render(<Board />, { initialRoute: '/admin/health' });

    await user.click(screen.getByRole('button', { name: 'Send a test alert to my phone' }));

    expect(await screen.findByTestId('page-test-outcome')).toHaveTextContent(
      'No device set up: turn on alerts in Account'
    );
    expect(screen.getByRole('link', { name: 'Open Account' })).toHaveAttribute(
      'href',
      '/account?section=notifications'
    );
  });

  it('says sending failed when every device refused', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { mode: 'test', outcome: 'failed', sent: 0, devices: 1 },
      error: null,
    });
    const { user } = render(<Board />, { initialRoute: '/admin/health' });

    await user.click(screen.getByRole('button', { name: 'Send a test alert to my phone' }));

    expect(await screen.findByTestId('page-test-outcome')).toHaveTextContent('Sending failed');
  });

  it('says sending failed when the call itself fails', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: null,
      error: new Error('Edge Function returned a non-2xx status code'),
    });
    const { user } = render(<Board />, { initialRoute: '/admin/health' });

    await user.click(screen.getByRole('button', { name: 'Send a test alert to my phone' }));

    expect(await screen.findByTestId('page-test-outcome')).toHaveTextContent('Sending failed');
  });

  it('does not count a sent test as confirmed', async () => {
    mockSupabase.functions.invoke.mockResolvedValue({
      data: { mode: 'test', outcome: 'sent', sent: 1, devices: 1 },
      error: null,
    });
    const { user } = render(<Board />, { initialRoute: '/admin/health' });
    expect(await screen.findByTestId('page-last-confirmed')).toHaveTextContent(
      'Last confirmed on a device: never'
    );

    await user.click(screen.getByRole('button', { name: 'Send a test alert to my phone' }));

    expect(await screen.findByTestId('page-test-outcome')).toHaveTextContent('Sent to 1 device');
    expect(screen.getByTestId('page-last-confirmed')).toHaveTextContent(
      'Last confirmed on a device: never'
    );
    expect(confirmCalls()).toHaveLength(0);
  });
});

describe('PhoneAlertsCard: opening the test alert link', () => {
  it('records the confirmation once and then shows when', async () => {
    render(<Board />, { initialRoute: '/admin/health?confirmTest=test-7' });

    expect(await screen.findByText('Confirmed: this device gets alerts.')).toBeInTheDocument();
    expect(confirmCalls()).toHaveLength(1);
    expect(mockSupabase.rpc).toHaveBeenCalledWith('confirm_operator_page_test', {
      p_test_id: 'test-7',
    });
    await waitFor(() =>
      expect(screen.getByTestId('page-last-confirmed')).toHaveTextContent(
        'Last confirmed on a device: Nov 29, 12:00 PM (5 min ago)'
      )
    );
  });

  it('without the link, records nothing', async () => {
    render(<Board />, { initialRoute: '/admin/health' });

    expect(await screen.findByTestId('page-last-confirmed')).toHaveTextContent(
      'Last confirmed on a device: never'
    );
    expect(confirmCalls()).toHaveLength(0);
  });

  it('says so when the confirmation is refused', async () => {
    mockSupabase.rpc.mockImplementation(() =>
      createChainableQuery({ data: null, error: { message: 'Test alert not found' } })
    );

    render(<Board />, { initialRoute: '/admin/health?confirmTest=someone-elses' });

    expect(
      await screen.findByText('This test alert could not be confirmed. Send a new one.')
    ).toBeInTheDocument();
    expect(screen.getByTestId('page-last-confirmed')).toHaveTextContent(
      'Last confirmed on a device: never'
    );
  });
});

describe('PhoneAlertsCard: polling and the board clock', () => {
  it('ages the last confirmation by the board clock it is given', async () => {
    confirmations = [{ confirmed_at: '2026-11-29T17:00:00Z' }];
    const { rerender } = render(<Board />, { initialRoute: '/admin/health' });

    expect(await screen.findByTestId('page-last-confirmed')).toHaveTextContent('(5 min ago)');

    rerender(<Board now={NOW + 60 * 60_000} />);
    expect(screen.getByTestId('page-last-confirmed')).toHaveTextContent('(1 hr ago)');
  });
});

describe('PhoneAlertsCard: nobody has a device set up (MYK9-3816)', () => {
  const answerCount = (count: number) =>
    mockSupabase.rpc.mockImplementation(() => createChainableQuery({ data: count, error: null }));

  it('warns without anyone pressing the test button', async () => {
    answerCount(0);
    render(<Board />, { initialRoute: '/admin/health' });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No site admin has a device set up. Urgent alerts will come by email only.'
    );
    expect(mockSupabase.rpc).toHaveBeenCalledWith('operator_page_device_count');
    expect(mockSupabase.functions.invoke).not.toHaveBeenCalled();
  });

  it('says nothing when a device is set up', async () => {
    answerCount(1);
    render(<Board />, { initialRoute: '/admin/health' });

    await waitFor(() =>
      expect(mockSupabase.rpc).toHaveBeenCalledWith('operator_page_device_count')
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
