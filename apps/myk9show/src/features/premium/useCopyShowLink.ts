import { useCallback, useState } from 'react';
import { notifications } from '@/lib/notifications';

/** The public page exhibitors open to enter a show. */
export function showPublicUrl(showId: string): string {
  return `${window.location.origin}/shows/${showId}`;
}

function copyViaTextarea(text: string) {
  const el = document.createElement('textarea');
  el.value = text;
  el.style.position = 'fixed';
  el.style.opacity = '0';
  document.body.appendChild(el);
  el.select();
  const ok = document.execCommand('copy');
  document.body.removeChild(el);
  if (!ok) throw new Error('Copy was blocked');
}

/**
 * Copies a show's public link and says so. Shared by the Landing Page card and the Show Desk
 * Entry status card (MYK9-3058), so there is one copy path and one set of messages.
 */
export function useCopyShowLink(showId: string) {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(async () => {
    const url = showPublicUrl(showId);
    const done = () => {
      setCopied(true);
      notifications.success('Link copied', { description: 'Share it with exhibitors.' });
      setTimeout(() => setCopied(false), 2000);
    };
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      else copyViaTextarea(url);
      done();
    } catch {
      try {
        copyViaTextarea(url);
        done();
      } catch {
        notifications.error('Could not copy — please copy the URL manually.');
      }
    }
  }, [showId]);
  return { copied, copy, url: showPublicUrl(showId) };
}
