import {
  fetchShowEmailDeliveryHistory,
  type EmailDeliveryCursor,
  type EmailDeliveryHistoryPage,
  type EmailDeliverySupabaseClient,
} from './api';

/** Trimmed, lowercased and de-duplicated, blanks dropped (the server matches the same way). */
export function normalizeRecipientEmails(emails: readonly (string | null | undefined)[]): string[] {
  return [...new Set(emails.map(email => (email ?? '').trim().toLowerCase()).filter(Boolean))];
}

function newerFirst(
  a: EmailDeliveryHistoryPage['rows'][number],
  b: EmailDeliveryHistoryPage['rows'][number]
) {
  if (a.attempted_at !== b.attempted_at) return a.attempted_at < b.attempted_at ? 1 : -1;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

/**
 * MYK9-2506: one entry form's history across its owners' addresses. The read model narrows to
 * one address, so each address is read with the same keyset cursor and the pages are merged in
 * the read model's own order (newest first, then id). The merged page keeps the newest `limit`
 * rows; the next page starts after the last row kept, so no row is skipped or repeated.
 */
export async function fetchShowEmailDeliveryHistoryForRecipients(args: {
  supabase: EmailDeliverySupabaseClient;
  showId: string;
  recipientEmails: readonly string[];
  cursor?: EmailDeliveryCursor | null;
  limit?: number;
}): Promise<EmailDeliveryHistoryPage> {
  const limit = args.limit ?? 50;
  const pages = await Promise.all(
    args.recipientEmails.map(recipientEmail =>
      fetchShowEmailDeliveryHistory({
        supabase: args.supabase,
        showId: args.showId,
        recipientEmail,
        cursor: args.cursor ?? null,
        limit,
      })
    )
  );
  if (pages.length === 1 && pages[0]) return pages[0];
  const merged = pages.flatMap(page => page.rows).sort(newerFirst);
  const rows = merged.slice(0, limit);
  const last = rows[rows.length - 1];
  const more = merged.length > limit || pages.some(page => page.nextCursor);
  return {
    rows,
    nextCursor: more && last ? { createdAt: last.attempted_at, id: last.id } : null,
  };
}
