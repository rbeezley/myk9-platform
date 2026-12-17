import { describe, it, expect, beforeEach } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@/test/utils/testUtils';
import { useAnnouncementStore } from '@/store/announcementStore';
import { useMessageStore } from '@/store/messageStore';
import { useNotificationStore } from '@/store/notificationStore';
import { UnreadMessagesStrip } from './UnreadMessagesStrip';

describe('UnreadMessagesStrip', () => {
  beforeEach(() => {
    useNotificationStore.setState({ unreadCount: 0, isCenterOpen: false });
    useAnnouncementStore.setState({ unreadCount: 0 });
    useMessageStore.setState({ unreadCount: 0 });
  });

  it('renders nothing when nothing is unread', () => {
    render(<UnreadMessagesStrip />);
    expect(screen.queryByTestId('ringside-unread-strip')).toBeNull();
  });

  it('counts the whole inbox and opens the Message Center', async () => {
    useNotificationStore.setState({ unreadCount: 1 });
    useAnnouncementStore.setState({ unreadCount: 2 });
    useMessageStore.setState({ unreadCount: 3 });
    render(<UnreadMessagesStrip />);
    const strip = screen.getByRole('button', { name: 'Messages and announcements (6)' });
    expect(strip).toHaveClass('min-h-11', 'w-full');
    await userEvent.click(strip);
    expect(useNotificationStore.getState().isCenterOpen).toBe(true);
  });
});
