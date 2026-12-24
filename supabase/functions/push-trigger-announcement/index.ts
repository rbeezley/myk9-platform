import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import webpush from 'npm:web-push@3.6.7';

import { handle } from '../_shared/http/handler.ts';
import { HttpError } from '../_shared/http/responses.ts';
import { loadPushSubscriptions, sendWebPushBatch } from '../_shared/pushFanout.ts';
import { requirePushWebhookSecret } from '../_shared/pushWebhookAuth.ts';
import { resolveAnnouncementAudience } from './audience.ts';

interface AnnouncementRecord {
  id: string;
  show_id: string;
  author_id: string;
  author_role: string;
  title: string;
  content: string;
  priority: 'normal' | 'high' | 'urgent';
}

interface WebhookPayload {
  type: 'INSERT';
  table: 'show_announcements';
  record: AnnouncementRecord;
}

const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY')!;
const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY')!;
const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@myk9show.com';

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength - 1) + '…';
}

handle<WebhookPayload>(
  { auth: 'none', beforeBody: requirePushWebhookSecret },
  async ({ body: payload, supabase }) => {
    const announcement = payload.record;

    if (
      !announcement?.id ||
      !announcement?.show_id ||
      !announcement?.priority ||
      !announcement?.title ||
      !announcement?.content
    ) {
      console.error('push-trigger-announcement: invalid payload', JSON.stringify(payload));
      throw new HttpError(400, 'Invalid payload');
    }

    if (announcement.priority === 'normal') {
      return { status: 'no_push_needed', reason: 'normal_priority' };
    }

    const userIds = await resolveAnnouncementAudience(
      supabase,
      announcement.show_id,
      announcement.author_id
    );

    console.log(
      `push-trigger-announcement: show=${announcement.show_id} priority=${announcement.priority} audience=${userIds.length}`
    );

    if (userIds.length === 0) {
      return { status: 'no_users_to_notify' };
    }

    // Chunked reads; throws if any chunk fails rather than sending to part.
    const allSubscriptions = await loadPushSubscriptions(supabase, userIds);

    if (allSubscriptions.length === 0) {
      return { status: 'no_subscriptions_found' };
    }

    // One notification per account — dedupe by user_id to avoid hitting the same
    // person twice when they have multiple push subscriptions (e.g. Chrome browser
    // + installed PWA both registered on the same device).
    const seenUserIds = new Set<string>();
    const dedupedSubscriptions = allSubscriptions.filter(sub => {
      if (seenUserIds.has(sub.user_id)) return false;
      seenUserIds.add(sub.user_id);
      return true;
    });

    const pushPayload = JSON.stringify({
      type: 'announcement',
      title: announcement.title,
      body: truncate(announcement.content, 200),
      priority: announcement.priority,
      actionUrl: `/at-show/${announcement.show_id}`,
      timestamp: Date.now(),
      data: {
        announcementId: announcement.id,
        showId: announcement.show_id,
        authorRole: announcement.author_role,
      },
    });

    // Concurrency-limited, with a per-send timeout and an overall send deadline.
    const result = await sendWebPushBatch(webpush, supabase, dedupedSubscriptions, pushPayload, {
      label: 'push-trigger-announcement',
    });

    return {
      sent: result.sent,
      total_subscriptions: allSubscriptions.length,
      failed: result.failed,
      expired: result.expired,
      truncated: result.truncated,
    };
  }
);
