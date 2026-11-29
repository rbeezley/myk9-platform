/**
 * MYK9-2571: the secretary's request line names the fee difference from the
 * server's ONE batch quote (`quote_class_change_fees_batch`) for every waiting
 * request, by the same helper the exhibitor's Change class sheet reads. Display only.
 */
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { MoveUpRequestsTab } from './MoveUpRequestsTab';

const mocks = vi.hoisted(() => ({
  details: vi.fn(),
  names: vi.fn(),
  quote: vi.fn(),
  pending: vi.fn(),
}));

const REQUEST = vi.hoisted(() => ({
  id: 'req-1',
  class_id: 'class-novice',
  trial_id: 'trial-1',
  entry_status: 'move-up-requested',
  jump_height: null,
  special_requests: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  handler: 'Alice',
  armband: '1',
  dog: { id: 'dog-1', name: 'Scout', call_name: 'Scout' },
  class: { id: 'class-novice', name: 'Container Novice A', class_number: '1', trial_id: 'trial-1' },
}));

vi.mock('@/services/database/day-of-operations', () => ({
  getPendingMoveUpRequests: mocks.pending,
  getClassesWithCapacity: vi.fn().mockResolvedValue({
    data: [
      {
        id: 'class-adv',
        name: 'Container Advanced A',
        class_number: null,
        max_entries: 12,
        trial_id: 'trial-1',
        accepted_count: 4,
        available_spots: 8,
        element: 'Container',
        level: 'Advanced',
        section: 'A',
      },
    ],
    error: null,
  }),
}));
vi.mock('@/services/show-day/requestManagement', () => ({
  acceptClassChangeRequestReplicated: vi.fn(),
  approveMoveUpRequestReplicated: vi.fn(),
  denyMoveUpRequestReplicated: vi.fn(),
}));
vi.mock('@/services/database/entries/classChangeRequests', async importActual => ({
  ...(await importActual<typeof import('@/services/database/entries/classChangeRequests')>()),
  getClassChangeRequestDetails: mocks.details,
  getRequestedClassesByIds: mocks.names,
  quoteClassChangeFeesBatch: mocks.quote,
}));
vi.mock('@/services/database/trials', () => ({
  getTrialsByShow: vi.fn().mockResolvedValue({ data: [], error: null }),
}));

const ASK = { entryId: 'req-1', toClassId: 'class-adv' };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pending.mockResolvedValue({ data: [REQUEST], error: null });
  mocks.details.mockResolvedValue({
    'req-1': {
      entryId: 'req-1',
      targetClassId: 'class-adv',
      reason: 'finished_level',
      requestedAt: null,
    },
  });
  mocks.names.mockResolvedValue({ 'class-adv': { name: 'Container Advanced A', trialId: null } });
});

/** Let the quote settle, so a "says nothing" check is not made before it answers. */
async function quoteSettled() {
  await waitFor(() => expect(mocks.quote).toHaveBeenCalled());
  await act(async () => {
    await Promise.allSettled(mocks.quote.mock.results.map(r => r.value));
  });
}

async function factsLine() {
  render(<MoveUpRequestsTab showId="show-1" />);
  return screen.findByTestId('class-change-target-facts');
}

describe('MoveUpRequestsTab fee difference', () => {
  it('asks the server for the request entry and the class it asks for', async () => {
    mocks.quote.mockResolvedValue({});
    await factsLine();
    await waitFor(() => expect(mocks.quote).toHaveBeenCalledWith([ASK]));
  });

  it('asks once for every waiting request, and names each difference', async () => {
    mocks.pending.mockResolvedValue({
      data: [
        REQUEST,
        { ...REQUEST, id: 'req-2', dog: { id: 'dog-2', name: 'Pip', call_name: 'Pip' } },
      ],
      error: null,
    });
    mocks.details.mockResolvedValue({
      'req-1': { entryId: 'req-1', targetClassId: 'class-adv', reason: null, requestedAt: null },
      'req-2': { entryId: 'req-2', targetClassId: 'class-adv', reason: null, requestedAt: null },
    });
    mocks.quote.mockResolvedValue({
      'req-1:class-adv': { fromFee: 30, toFee: 45 },
      'req-2:class-adv': { fromFee: 30, toFee: 25 },
    });
    render(<MoveUpRequestsTab showId="show-1" />);
    await waitFor(() => {
      const lines = screen.getAllByTestId('class-change-target-facts');
      expect(lines).toHaveLength(2);
      expect(lines[0]).toHaveTextContent('Exhibitor owes the club $15.00');
      expect(lines[1]).toHaveTextContent('The club owes the exhibitor $5.00');
    });
    expect(mocks.quote).toHaveBeenCalledTimes(1);
    expect(mocks.quote).toHaveBeenCalledWith([ASK, { entryId: 'req-2', toClassId: 'class-adv' }]);
  });

  it('shows no amount after Refresh until the new quote answers', async () => {
    mocks.quote.mockResolvedValueOnce({ 'req-1:class-adv': { fromFee: 30, toFee: 45 } });
    const facts = await factsLine();
    await waitFor(() => expect(facts).toHaveTextContent('Exhibitor owes the club $15.00'));

    let answer: (value: unknown) => void = () => undefined;
    mocks.quote.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));

    await waitFor(() => expect(mocks.quote).toHaveBeenCalledTimes(2));
    const refreshed = await screen.findByTestId('class-change-target-facts');
    expect(refreshed).toHaveTextContent('4 of 12 entered');
    expect(refreshed).not.toHaveTextContent(/owes/);

    await act(async () => {
      answer({ 'req-1:class-adv': { fromFee: 30, toFee: 25 } });
    });
    await waitFor(() =>
      expect(screen.getByTestId('class-change-target-facts')).toHaveTextContent(
        'The club owes the exhibitor $5.00'
      )
    );
    expect(screen.getByTestId('class-change-target-facts')).not.toHaveTextContent('$15.00');
  });

  it.each([
    ['dearer', { fromFee: 30, toFee: 45 }, 'Exhibitor owes the club $15.00'],
    ['cheaper', { fromFee: 30, toFee: 25 }, 'The club owes the exhibitor $5.00'],
  ])('names the difference for a %s class', async (_label, quote, sentence) => {
    mocks.quote.mockResolvedValue({ 'req-1:class-adv': quote });
    // The list renders first; the fee fills in when its own quote answers.
    const facts = await factsLine();
    await waitFor(() => expect(facts).toHaveTextContent(sentence));
  });

  it.each([
    ['the fees match', { 'req-1:class-adv': { fromFee: 30, toFee: 30 } }],
    ['a fee is unpriced', { 'req-1:class-adv': { fromFee: 30, toFee: null } }],
    ['the quote left the class out', {}],
  ])('says nothing when %s', async (_label, quote) => {
    mocks.quote.mockResolvedValue(quote);
    const facts = await factsLine();
    await quoteSettled();
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes|\$0/);
  });

  it('shows the request and its actions while the quote never answers', async () => {
    mocks.quote.mockReturnValue(new Promise(() => undefined));
    const facts = await factsLine();
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes/);
    expect(screen.getByText('Scout')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
    // The quote starts after the list renders, so wait for it rather than race it.
    await waitFor(() => expect(mocks.quote).toHaveBeenCalledWith([ASK]));
    expect(facts).not.toHaveTextContent(/owes/);
  });

  it('says nothing, and keeps the request line, when the quote fails', async () => {
    mocks.quote.mockRejectedValue(new Error('network'));
    const facts = await factsLine();
    await quoteSettled();
    expect(facts).toHaveTextContent('4 of 12 entered');
    expect(facts).not.toHaveTextContent(/owes/);
    expect(screen.getByRole('button', { name: 'Accept' })).toBeEnabled();
  });
});
