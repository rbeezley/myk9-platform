import { describe, expect, it, vi } from 'vitest';
import type { EmailDeliveryRpcRow } from './readModel';
import {
  fetchShowEmailDeliveryHistoryForRecipients,
  normalizeRecipientEmails,
} from './recipientsHistory';

const row = (id: string, attempted_at: string, recipient_email: string) =>
  ({ id, attempted_at, recipient_email }) as unknown as EmailDeliveryRpcRow;

/** A fake read model: each address's rows, newest first, after the cursor, limit + 1. */
function fakeSupabase(byEmail: Record<string, EmailDeliveryRpcRow[]>) {
  const rpc = vi.fn(async (_name: string, args: Record<string, unknown>) => {
    const before = args.p_before_created_at as string | null;
    const beforeId = args.p_before_id as string | null;
    const rows = (byEmail[args.p_recipient_email as string] ?? []).filter(
      r =>
        !before || r.attempted_at < before || (r.attempted_at === before && r.id < (beforeId ?? ''))
    );
    return { data: rows.slice(0, (args.p_limit as number) + 1), error: null };
  });
  return { rpc } as unknown as Parameters<
    typeof fetchShowEmailDeliveryHistoryForRecipients
  >[0]['supabase'];
}

describe('fetchShowEmailDeliveryHistoryForRecipients (MYK9-2506)', () => {
  it('normalises addresses: trimmed, lowercased, de-duplicated, blanks dropped', () => {
    expect(normalizeRecipientEmails([' A@x.com ', 'a@x.com', '', null, 'b@x.com'])).toEqual([
      'a@x.com',
      'b@x.com',
    ]);
  });

  it('merges the owners pages newest first and pages on without skipping or repeating', async () => {
    const supabase = fakeSupabase({
      'a@x.com': [row('a3', '2026-11-05', 'a@x.com'), row('a1', '2026-11-01', 'a@x.com')],
      'b@x.com': [row('b4', '2026-11-04', 'b@x.com'), row('b2', '2026-11-02', 'b@x.com')],
    });
    const args = { supabase, showId: 'show-1', recipientEmails: ['a@x.com', 'b@x.com'], limit: 3 };

    const first = await fetchShowEmailDeliveryHistoryForRecipients(args);
    expect(first.rows.map(r => r.id)).toEqual(['a3', 'b4', 'b2']);
    expect(first.nextCursor).toEqual({ createdAt: '2026-11-02', id: 'b2' });

    const second = await fetchShowEmailDeliveryHistoryForRecipients({
      ...args,
      cursor: first.nextCursor,
    });
    expect(second.rows.map(r => r.id)).toEqual(['a1']);
    expect(second.nextCursor).toBeNull();
  });
});
