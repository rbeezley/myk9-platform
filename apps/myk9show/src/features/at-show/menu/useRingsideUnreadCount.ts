import { useAnnouncementStore } from '@/store/announcementStore';
import { useMessageStore } from '@/store/messageStore';
import { useNotificationStore } from '@/store/notificationStore';

/** The whole inbox: notifications, announcements and messages. One sum, so every ringside sign agrees. */
export function useRingsideUnreadCount(): number {
  return (
    useNotificationStore(s => s.unreadCount) +
    useAnnouncementStore(s => s.unreadCount) +
    useMessageStore(s => s.unreadCount)
  );
}
