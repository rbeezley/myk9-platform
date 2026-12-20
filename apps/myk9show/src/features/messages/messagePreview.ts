import type { NotificationPayload } from '@myk9/notifications';
import type { Message } from './types';

/**
 * A message pops up as a toast only while it is still news (MYK9-3293). An older unread message
 * stays in the inbox with its unread badge: it is not replayed over the page as if it just
 * arrived, which is how a Dec 4 waitlist offer kept appearing as "Just now" on every load.
 */
export const MESSAGE_TOAST_MAX_AGE_MS = 10 * 60 * 1000;

const PREVIEW_LENGTH = 100;
const LINK = /https?:\/\//i;
const LINK_STAND_IN = '(link in message)';

/**
 * The message text for a preview (thread list, toast): each web address is replaced by
 * "(link in message)", so a raw checkout link is never shown out of context but the reader knows
 * where to find it. Word by word, so text around a link and link-free messages stay as written.
 * The message itself keeps its full text.
 */
export function messagePreviewText(body: string, maxLength = PREVIEW_LENGTH): string {
  const words = body.split(/\s+/).filter(Boolean);
  if (!words.some(word => LINK.test(word))) return truncate(body, maxLength);
  const kept: string[] = [];
  for (const word of words) {
    if (!LINK.test(word)) {
      kept.push(word);
      continue;
    }
    const previous = kept.length - 1;
    if (previous >= 0) kept[previous] = (kept[previous] as string).replace(/:$/, '');
    if (kept[previous] !== LINK_STAND_IN) kept.push(LINK_STAND_IN);
  }
  return truncate(kept.join(' '), maxLength);
}

/** Cuts at a whole character (never half an emoji), marking the cut with an ellipsis. */
function truncate(text: string, maxLength: number): string {
  const chars = Array.from(text);
  return chars.length > maxLength
    ? `${chars
        .slice(0, maxLength - 1)
        .join('')
        .trimEnd()}…`
    : text;
}

/**
 * The toast for a newly arrived message, or `null` when the message is too old to be news.
 * Its time is when the message was sent, never when this device happened to read it.
 */
export function messageToastPayload(
  message: Pick<Message, 'id' | 'body' | 'created_at' | 'sender_name'>,
  now: number = Date.now()
): NotificationPayload | null {
  const sentAt = Date.parse(message.created_at);
  if (!Number.isFinite(sentAt) || now - sentAt > MESSAGE_TOAST_MAX_AGE_MS) return null;
  return {
    id: `msg-${message.id}`,
    type: 'announcement',
    title: message.sender_name ?? 'New message',
    body: messagePreviewText(message.body, 240),
    priority: 'normal',
    timestamp: Math.min(sentAt, now),
  };
}
