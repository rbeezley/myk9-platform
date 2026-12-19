import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { SupportTicketThread } from './SupportTicketThread';

const hookState = vi.hoisted(() => ({
  markRead: vi.fn(),
  postMessage: vi.fn(),
  withNote: false,
  // React Query hands back the same data array until it refetches; the mock does too.
  cache: new Map<boolean, unknown>(),
}));

vi.mock('./useSupportTickets', () => ({
  useSupportTicketMessages: () => {
    const cached = hookState.cache.get(hookState.withNote);
    if (cached) return cached;
    const result = {
      isLoading: false,
      error: null,
      data: [
        {
          id: 'm1',
          ticketId: 'ticket-1',
          senderId: 'user-1',
          body: 'My armband is missing.',
          isFromOperator: false,
          isPrivateNote: false,
          readAt: null,
          createdAt: '2026-07-05T01:00:00.000Z',
        },
        {
          id: 'm2',
          ticketId: 'ticket-1',
          senderId: 'admin-1',
          body: 'I am checking that now.',
          isFromOperator: true,
          isPrivateNote: false,
          readAt: null,
          createdAt: '2026-07-05T01:01:00.000Z',
        },
        ...(hookState.withNote
          ? [
              {
                id: 'n1',
                ticketId: 'ticket-1',
                senderId: 'admin-1',
                body: 'Checked her entry; filed a bug.',
                isFromOperator: true,
                isPrivateNote: true,
                readAt: null,
                createdAt: '2026-07-05T01:02:00.000Z',
              },
            ]
          : []),
      ],
    };
    hookState.cache.set(hookState.withNote, result);
    return result;
  },
  useMarkSupportTicketMessagesRead: () => ({ mutate: hookState.markRead, error: null }),
  usePostSupportTicketMessage: () => ({
    mutate: hookState.postMessage,
    error: null,
    isPending: false,
  }),
}));

describe('SupportTicketThread', () => {
  beforeEach(() => {
    hookState.markRead.mockClear();
    hookState.postMessage.mockClear();
    hookState.withNote = false;
  });

  it('renders the thread, marks unread replies read, and posts a reply', async () => {
    render(<SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />);

    expect(screen.getByText('My armband is missing.')).toBeInTheDocument();
    expect(screen.getByText('I am checking that now.')).toBeInTheDocument();
    await waitFor(() => expect(hookState.markRead).toHaveBeenCalled());

    await userEvent.type(screen.getByPlaceholderText('Reply'), 'Thank you');
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(hookState.postMessage).toHaveBeenCalledWith(
      {
        ticketId: 'ticket-1',
        senderId: 'user-1',
        body: 'Thank you',
        isFromOperator: false,
      },
      expect.objectContaining({ onSuccess: expect.any(Function) })
    );
  });

  it('uses a multi-line reply box where Enter adds a line and Send posts the breaks', async () => {
    render(<SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />);

    const box = screen.getByLabelText('Reply to support ticket');
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveAttribute('rows', '4');

    await userEvent.type(box, 'Line one{Enter}Line two');
    expect(hookState.postMessage).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));

    expect(hookState.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ body: 'Line one\nLine two' }),
      expect.anything()
    );
  });

  it('keeps line breaks and text selection on message bubbles, and blocks an empty reply', () => {
    render(<SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />);

    const bubble = screen.getByText('My armband is missing.');
    expect(bubble).toHaveClass('whitespace-pre-wrap', 'select-text');
    expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();
  });

  describe('private notes (MYK9-3201)', () => {
    it('shows the owner no note and no Reply / Private note choice', () => {
      hookState.withNote = true;
      render(<SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />);

      expect(screen.queryByText('Checked her entry; filed a bug.')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Private note' })).not.toBeInTheDocument();
    });

    it('shows the operator the note, marked private', () => {
      hookState.withNote = true;
      render(<SupportTicketThread ticketId="ticket-1" currentUserId="admin-1" isOperator />);

      const note = screen.getByText('Checked her entry; filed a bug.');
      expect(note).toHaveTextContent('Private note, not sent');
    });

    it('lets the operator save a private note instead of a reply', async () => {
      render(<SupportTicketThread ticketId="ticket-1" currentUserId="admin-1" isOperator />);

      expect(screen.getByRole('button', { name: 'Reply' })).toHaveAttribute('aria-pressed', 'true');
      await userEvent.click(screen.getByRole('button', { name: 'Private note' }));
      await userEvent.type(
        screen.getByLabelText('Private note on support ticket'),
        'Waiting on club'
      );
      await userEvent.click(screen.getByRole('button', { name: 'Save private note' }));

      expect(hookState.postMessage).toHaveBeenCalledWith(
        {
          ticketId: 'ticket-1',
          senderId: 'admin-1',
          body: 'Waiting on club',
          isFromOperator: true,
          isPrivateNote: true,
        },
        expect.anything()
      );
    });

    it('keeps the note draft out of the reply box when the operator switches back', async () => {
      render(<SupportTicketThread ticketId="ticket-1" currentUserId="admin-1" isOperator />);

      await userEvent.click(screen.getByRole('button', { name: 'Private note' }));
      await userEvent.type(screen.getByLabelText('Private note on support ticket'), 'Secret');
      await userEvent.click(screen.getByRole('button', { name: 'Reply' }));

      expect(screen.getByLabelText('Reply to support ticket')).toHaveValue('');
      expect(screen.getByRole('button', { name: 'Send reply' })).toBeDisabled();

      await userEvent.click(screen.getByRole('button', { name: 'Private note' }));
      expect(screen.getByLabelText('Private note on support ticket')).toHaveValue('Secret');
    });

    it('marks the owner thread read once, not on every render', async () => {
      hookState.withNote = true;
      const { rerender } = render(
        <SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />
      );
      await waitFor(() => expect(hookState.markRead).toHaveBeenCalledTimes(1));
      rerender(<SupportTicketThread ticketId="ticket-1" currentUserId="user-1" />);
      expect(hookState.markRead).toHaveBeenCalledTimes(1);
    });

    it('still sends an operator reply as a reply', async () => {
      render(<SupportTicketThread ticketId="ticket-1" currentUserId="admin-1" isOperator />);

      await userEvent.type(screen.getByLabelText('Reply to support ticket'), 'Open My Entries');
      await userEvent.click(screen.getByRole('button', { name: 'Send reply' }));

      expect(hookState.postMessage).toHaveBeenCalledWith(
        {
          ticketId: 'ticket-1',
          senderId: 'admin-1',
          body: 'Open My Entries',
          isFromOperator: true,
        },
        expect.anything()
      );
    });
  });
});
