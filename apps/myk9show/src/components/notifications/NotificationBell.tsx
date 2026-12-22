import { Bell } from 'lucide-react';
import { useNotificationStore } from '@/store/notificationStore';
import { useAnnouncementStore } from '@/store/announcementStore';
import { useMessageStore } from '@/store/messageStore';

export function NotificationBell() {
  const unreadCount = useNotificationStore(s => s.unreadCount);
  const openCenter = useNotificationStore(s => s.openCenter);
  const announcementUnread = useAnnouncementStore(s => s.unreadCount);
  const messageUnread = useMessageStore(s => s.unreadCount);

  const totalUnread = unreadCount + announcementUnread + messageUnread;
  const badgeLabel = totalUnread > 99 ? '99+' : String(totalUnread);

  return (
    <button
      aria-label={totalUnread > 0 ? `Message Center ${badgeLabel} unread` : 'Message Center'}
      onClick={openCenter}
      className="relative flex min-h-11 min-w-[44px] items-center justify-center rounded-md px-[2px] py-2 hover:bg-muted md:min-w-11 md:px-2"
    >
      <Bell aria-hidden="true" className="h-5 w-5" />
      {totalUnread > 0 && (
        <span className="absolute -top-1 -right-1 flex h-[min(1.25rem,24px)] w-[min(1.25rem,24px)] items-center justify-center rounded-full bg-red-600 text-[length:min(0.875rem,14px)] text-white md:h-5 md:w-5 md:text-xs">
          {badgeLabel}
        </span>
      )}
    </button>
  );
}
