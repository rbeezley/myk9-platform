import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '@/test/utils/testUtils';
import { SupportTicketThread } from './SupportTicketThread';

const hookState = vi.hoisted(() => ({
  markRead: vi.fn(),
  postMessage: vi.fn(),
}));

vi.mock('./useSupportTickets', () => ({
  useSupportTicketMessages: () => ({
    isLoading: false,
    error: null,
    data: [
      {
        id: 'm1',
        ticketId: 'ticket-1',
        senderId: 'user-1',
        body: 'My armband is missing.',
        isFromOperator: false,
        readAt: null,
        createdAt: '2026-07-05T01:00:00.000Z',
      },
      {
        id: 'm2',
        ticketId: 'ticket-1',
        senderId: 'admin-1',
        body: 'I am checking that now.',
        isFromOperator: true,
        readAt: null,
        createdAt: '2026-07-05T01:01:00.000Z',
      },
    ],
  }),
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
});
