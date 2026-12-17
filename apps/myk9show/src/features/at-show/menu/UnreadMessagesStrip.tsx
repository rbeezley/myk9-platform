/**
 * A full-width strip under the ringside header row, shown only while the inbox has
 * unread items (MYK9-3182). The menu's tiny count badge was easy to miss, and a text
 * button in the header row overflowed narrow phones, so this is its own row.
 *
 * INTENT: it opens the Message Center over the screen; it never leaves ringside. It sits under the
 * header and scrolls with the list: never pinned, and never on the scoresheet (MYK9-3182).
 */
import { MessageSquare } from 'lucide-react';
import { useNotificationStore } from '@/store/notificationStore';
import { cn } from '@/lib/utils';
import { useRingsideUnreadCount } from './useRingsideUnreadCount';

export function UnreadMessagesStrip({ className }: { className?: string }) {
  const unread = useRingsideUnreadCount();
  if (unread <= 0) return null;
  return (
    <button
      type="button"
      data-testid="ringside-unread-strip"
      aria-label={`Messages and announcements (${unread})`}
      onClick={() => useNotificationStore.getState().openCenter()}
      className={cn(
        'flex min-h-11 w-full items-center justify-center gap-2 border-b border-primary/30 bg-primary/10 px-3 text-sm font-semibold text-foreground hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        className
      )}
    >
      <MessageSquare className="h-4 w-4 shrink-0" aria-hidden />
      <span className="min-w-0 truncate">Messages and announcements</span>
      <span className="shrink-0">({unread})</span>
    </button>
  );
}
