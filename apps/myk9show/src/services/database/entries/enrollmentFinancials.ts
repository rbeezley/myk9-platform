/**
 * The entry-form payment and payer data joined onto replicated entry rows.
 */
import { DEFAULT_TIMEOUT_MS, withTimeout } from '@myk9/core';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import { timeoutSignal } from '@/lib/serverReachability';
import type { ReplicatedEntry } from '@/services/replication/ReplicatedEntriesTable';
import { supabase } from '../supabaseClient';
import { isOffline } from './handlerHydration';

// `handler_id` and `payer` are the entry form's payer, the person the Financial
// Report groups money under (MYK9-2723). Every report read path shares this one select.
export const ENROLLMENT_FINANCIAL_SELECT = `
        id,
        payment_status,
        handler_id,
        payer:handler_id (
          first_name,
          last_name
        )
      `;

export interface EnrollmentFinancials {
  byId: ReadonlyMap<string, Record<string, unknown>>;
  /** Ids whose read failed: their form data is unknown, not absent. */
  unreadIds: ReadonlySet<string>;
}

/**
 * MYK9-3472: one bounded `.in()` per ID_CHUNK_SIZE ids (a long list overflows the URL), each
 * under its own deadline. A failed batch never fails the entry read (reports must still print
 * offline); its ids are returned as unread so the report can say so.
 */
export async function loadEnrollmentFinancials(
  entries: ReadonlyArray<ReplicatedEntry>
): Promise<EnrollmentFinancials> {
  const ids = [
    ...new Set(
      entries.map(entry => entry.registrationId).filter((id): id is string => Boolean(id))
    ),
  ];
  const byId = new Map<string, Record<string, unknown>>();
  const unreadIds = new Set<string>();

  await Promise.all(
    chunk(ids, ID_CHUNK_SIZE).map(async batch => {
      try {
        // Offline the read can only fail, or stall a print for its full deadline.
        if (isOffline()) throw new Error('Entry form financials: offline');
        const { data, error } = await withTimeout(
          supabase
            .from('enrollments')
            .select(ENROLLMENT_FINANCIAL_SELECT)
            .in('id', batch)
            .abortSignal(timeoutSignal(DEFAULT_TIMEOUT_MS)),
          DEFAULT_TIMEOUT_MS,
          'Entry form financials'
        );
        if (error || !data) throw new Error('Entry form financials: read failed');
        for (const row of data as Record<string, unknown>[]) byId.set(String(row.id), row);
      } catch {
        for (const id of batch) unreadIds.add(id);
      }
    })
  );

  return { byId, unreadIds };
}

/** The `registration` join for one entry row; flags a form whose read failed. */
export function registrationJoin(
  entry: ReplicatedEntry,
  financials: EnrollmentFinancials
): { registration?: Record<string, unknown> | null; registrationReadFailed?: true } {
  const id = entry.registrationId;
  if (!id) return {};
  if (financials.unreadIds.has(id)) return { registration: null, registrationReadFailed: true };
  return { registration: financials.byId.get(id) ?? null };
}
