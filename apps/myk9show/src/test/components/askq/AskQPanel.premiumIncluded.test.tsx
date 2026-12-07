import { act, fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { AskQPanel } from '@/components/askq/AskQPanel';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import * as askqService from '@/services/askqService';

// MYK9-2598: the AskQ limit shown is the server's answer (reserve_askq_query),
// and there is no "Upgrade for more queries" link while premium_included is on.

vi.mock('@/services/askqService');
vi.mock('@/features/support/supportTickets', () => ({ createSupportTicket: vi.fn() }));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({
    user: { id: 'user-1' },
    userWithRoles: { roles: ['exhibitor'], scopes: [], permissions: [] },
  }),
}));

const gate = vi.hoisted(() => ({ isPremium: false, premiumIncluded: false as boolean | null }));
vi.mock('@/hooks/useSubscriptionGate', () => ({
  useSubscriptionGate: () => ({ isPremium: gate.isPremium, premiumIncluded: gate.premiumIncluded }),
}));

function emptyStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.close();
    },
  });
}

async function ask(text: string) {
  act(() => useAskQPanelStore.getState().open());
  const view = render(<AskQPanel />, { initialRoute: '/dogs' });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  await view.user.click(screen.getByRole('button', { name: 'Send query' }));
  return view;
}

describe('AskQPanel and the premium_included switch', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(askqService.sendAskQQuery).mockReset();
    vi.mocked(askqService.parseSSEStream).mockReset();
    useAskQPanelStore.getState().close();
    gate.isPremium = false;
    gate.premiumIncluded = false;
  });

  it('shows the standard limit before any answer while on, even for a Premium account', () => {
    gate.isPremium = true;
    gate.premiumIncluded = true;
    act(() => useAskQPanelStore.getState().open());
    render(<AskQPanel />);

    expect(screen.getByText('10 of 10 remaining')).toBeInTheDocument();
  });

  it("shows the server's limit once it answers, not the Premium flag's", async () => {
    gate.isPremium = true;
    vi.mocked(askqService.sendAskQQuery).mockResolvedValue(emptyStream());
    vi.mocked(askqService.parseSSEStream).mockImplementation(async (_stream, onEvent) => {
      onEvent('meta', { remaining: 9, limit: 10, responseTimeMs: 1, queryLogId: 'log-1' });
      onEvent('done', {});
    });

    await ask('How did my dog do?');

    expect(await screen.findByText('9 of 10 remaining')).toBeInTheDocument();
  });

  it('has no upgrade link at the daily limit while on', async () => {
    gate.premiumIncluded = true;
    vi.mocked(askqService.sendAskQQuery).mockRejectedValue(
      new askqService.RateLimitError(0, 10, '2026-12-04T00:00:00.000Z')
    );

    await ask('One more');

    expect(
      await screen.findByText(/Daily limit reached\. Resets at midnight\./, {
        selector: 'p',
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Upgrade for more queries')).not.toBeInTheDocument();
  });

  it('has no upgrade link at the daily limit while the switch is unknown', async () => {
    gate.premiumIncluded = null;
    vi.mocked(askqService.sendAskQQuery).mockRejectedValue(
      new askqService.RateLimitError(0, 10, '2026-12-04T00:00:00.000Z')
    );

    await ask('One more');

    expect(
      await screen.findByText(/Daily limit reached\. Resets at midnight\./, {
        selector: 'p',
      })
    ).toBeInTheDocument();
    expect(screen.queryByText('Upgrade for more queries')).not.toBeInTheDocument();
  });

  it('keeps the upgrade link for a free account while off (paid mode unchanged)', async () => {
    vi.mocked(askqService.sendAskQQuery).mockRejectedValue(
      new askqService.RateLimitError(0, 10, '2026-12-04T00:00:00.000Z')
    );

    await ask('One more');

    expect(await screen.findByText('Upgrade for more queries')).toBeInTheDocument();
  });
});
