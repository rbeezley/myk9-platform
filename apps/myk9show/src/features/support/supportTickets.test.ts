import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildTicketSubject,
  createSupportTicket,
  listSupportTickets,
  postSupportTicketMessage,
  updateSupportTicketQuestionTag,
} from './supportTickets';

const mockFrom = vi.hoisted(() => vi.fn());
const mockRpc = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({
  supabase: { from: mockFrom, rpc: mockRpc },
}));

function makeQuery(result: { data: Record<string, unknown>[]; error: { message: string } | null }) {
  const query = {
    select: vi.fn(),
    order: vi.fn(),
    in: vi.fn(),
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  query.select.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.in.mockReturnValue(query);
  return query;
}

describe('support tickets', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('builds a concise ticket subject from the first sentence', () => {
    expect(buildTicketSubject('My armband is missing. I checked My Entries.')).toBe(
      'My armband is missing.'
    );
  });

  it('creates the ticket and first message through one transactional RPC', async () => {
    mockRpc.mockResolvedValue({ data: [{ id: 'ticket-1' }], error: null });

    await expect(
      createSupportTicket({
        ownerId: 'owner-1',
        body: 'Missing armband',
        diagnostics: {} as never,
        showId: 'show-1',
        isShowDayPriority: true,
      })
    ).resolves.toEqual({ id: 'ticket-1' });

    expect(mockRpc).toHaveBeenCalledWith(
      'create_support_ticket',
      expect.objectContaining({
        p_owner_id: 'owner-1',
        p_body: 'Missing armband',
      })
    );
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('truncates long subjects to fit the database check', () => {
    const subject = buildTicketSubject('A'.repeat(240));

    expect(subject).toHaveLength(200);
    expect(subject.endsWith('...')).toBe(true);
  });

  it('does not fetch people when owner resolution is not requested', async () => {
    const ticketQuery = makeQuery({ data: [], error: null });
    mockFrom.mockReturnValue(ticketQuery);

    await listSupportTickets();

    expect(mockFrom).toHaveBeenCalledTimes(1);
    expect(mockFrom).toHaveBeenCalledWith('support_tickets');
  });

  it('resolves ticket owners from people and preserves unresolved fallbacks', async () => {
    const ticketQuery = makeQuery({
      data: [
        {
          id: 'ticket-1',
          owner_id: 'owner-1',
          subject: 'Missing armband',
          status: 'open',
          is_show_day_priority: true,
          diagnostics: {},
          show_id: null,
          created_at: '2026-08-02T12:00:00.000Z',
          updated_at: '2026-08-02T12:01:00.000Z',
        },
        {
          id: 'ticket-2',
          owner_id: 'owner-unresolved',
          subject: 'Unknown owner',
          status: 'open',
          is_show_day_priority: false,
          diagnostics: {},
          show_id: null,
          created_at: '2026-08-02T12:00:00.000Z',
          updated_at: '2026-08-02T12:01:00.000Z',
        },
      ],
      error: null,
    });
    const peopleQuery = makeQuery({
      data: [
        {
          id: 'person-1',
          auth_user_id: 'owner-1',
          first_name: 'Jane',
          last_name: 'Exhibitor',
          email: 'jane@example.com',
        },
      ],
      error: null,
    });
    mockFrom.mockImplementation((table: string) =>
      table === 'support_tickets' ? ticketQuery : peopleQuery
    );

    const tickets = await listSupportTickets(undefined, { resolveOwners: true });

    expect(peopleQuery.in).toHaveBeenCalledWith('auth_user_id', ['owner-1', 'owner-unresolved']);
    expect(tickets[0]).toMatchObject({
      ownerPersonId: 'person-1',
      ownerName: 'Jane Exhibitor',
      ownerEmail: 'jane@example.com',
    });
    expect(tickets[1]).not.toHaveProperty('ownerName');
    expect(tickets[1]).not.toHaveProperty('ownerPersonId');
    expect(tickets[1]).not.toHaveProperty('ownerEmail');
  });

  it('falls back to ticket data when the people lookup is unavailable', async () => {
    const ticketQuery = makeQuery({
      data: [
        {
          id: 'ticket-1',
          owner_id: 'owner-1',
          subject: 'Missing armband',
          status: 'open',
          is_show_day_priority: true,
          diagnostics: {},
          show_id: null,
          created_at: '2026-08-02T12:00:00.000Z',
          updated_at: '2026-08-02T12:01:00.000Z',
        },
      ],
      error: null,
    });
    const peopleQuery = makeQuery({ data: [], error: { message: 'permission denied' } });
    mockFrom.mockImplementation((table: string) =>
      table === 'support_tickets' ? ticketQuery : peopleQuery
    );

    const tickets = await listSupportTickets(undefined, { resolveOwners: true });

    expect(tickets).toHaveLength(1);
    expect(tickets[0]).not.toHaveProperty('ownerName');
  });

  it('tags a ticket with a bank question and stamps when, and clears both together', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    mockFrom.mockReturnValue({ update });

    await updateSupportTicketQuestionTag('ticket-1', 'S-06');
    expect(mockFrom).toHaveBeenCalledWith('support_tickets');
    expect(update).toHaveBeenLastCalledWith({
      question_tag: 'S-06',
      question_tagged_at: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(eq).toHaveBeenCalledWith('id', 'ticket-1');

    await updateSupportTicketQuestionTag('ticket-1', null);
    expect(update).toHaveBeenLastCalledWith({ question_tag: null, question_tagged_at: null });
  });

  it('refuses a tag that is not in the question bank', async () => {
    await expect(updateSupportTicketQuestionTag('ticket-1', 'free text')).rejects.toThrow(
      'Choose a question from the list.'
    );
    expect(mockFrom).not.toHaveBeenCalled();
  });

  describe('postSupportTicketMessage (MYK9-3201)', () => {
    function wireTables() {
      const insert = vi.fn().mockResolvedValue({ error: null });
      const eq = vi.fn().mockResolvedValue({ error: null });
      const update = vi.fn().mockReturnValue({ eq });
      mockFrom.mockImplementation((table: string) =>
        table === 'support_ticket_messages' ? { insert } : { update }
      );
      return { insert, update, eq };
    }

    it('stores a private note and leaves the ticket status alone', async () => {
      const { insert, update } = wireTables();

      await postSupportTicketMessage({
        ticketId: 'ticket-1',
        senderId: 'admin-1',
        body: ' Waiting on club ',
        isFromOperator: true,
        isPrivateNote: true,
      });

      expect(insert).toHaveBeenCalledWith({
        ticket_id: 'ticket-1',
        sender_id: 'admin-1',
        body: 'Waiting on club',
        is_from_operator: true,
        is_private_note: true,
      });
      expect(update).not.toHaveBeenCalled();
    });

    it('still moves an operator reply to waiting', async () => {
      const { insert, update, eq } = wireTables();

      await postSupportTicketMessage({
        ticketId: 'ticket-1',
        senderId: 'admin-1',
        body: 'Open My Entries',
        isFromOperator: true,
      });

      expect(insert).toHaveBeenCalledWith(expect.objectContaining({ is_private_note: false }));
      expect(update).toHaveBeenCalledWith({ status: 'waiting' });
      expect(eq).toHaveBeenCalledWith('id', 'ticket-1');
    });

    it('refuses a note from someone who is not support', async () => {
      const { insert } = wireTables();

      await expect(
        postSupportTicketMessage({
          ticketId: 'ticket-1',
          senderId: 'owner-1',
          body: 'hidden',
          isFromOperator: false,
          isPrivateNote: true,
        })
      ).rejects.toThrow('Only support can write a private note.');
      expect(insert).not.toHaveBeenCalled();
    });
  });
});
