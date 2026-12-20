import type { NotificationPayload } from '@myk9/notifications';
import type { Message } from './types';

/**
 * A message pops up as a toast only while it is still news (MYK9-3293). An older unread message
 * stays in the inbox with its unread badge: it is not replayed over the page as if it just
 * arrived, which is how a Dec 4 waitlist offer kept appearing as "Just now" on every load.
 */
export const MESSAGE_TOAST_MAX_AGE_MS = 10 * 60 * 1000;

const PREVIEW_LENGTH = 100;
/** A web address, without the bracket or punctuation that closes the sentence around it. */
const URL_PATTERN = /:?\s*\bhttps?:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/gi;
const LINK_ONLY = 'Sent a link.';

/**
 * The message text for a preview (thread list, toast): web addresses removed, so a raw checkout
 * link is never shown out of context. The message itself keeps its full text.
 */
export function messagePreviewText(body: string, maxLength = PREVIEW_LENGTH): string {
  const withoutLinks = body.replace(URL_PATTERN, '');
  const linkRemoved = withoutLinks !== body;
  let text = withoutLinks
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;!?)\]])/g, '$1')
    .trim();
  if (linkRemoved && text.length === 0) return LINK_ONLY;
  if (linkRemoved && !/[.!?]$/.test(text)) text += '.';
  return text.length > maxLength ? `${text.substring(0, maxLength - 1).trimEnd()}…` : text;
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
