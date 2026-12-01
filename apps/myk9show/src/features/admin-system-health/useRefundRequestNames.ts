/**
 * The show, club and exhibitor names for the waiting refunds (MYK9-2538).
 *
 * Read apart from the queue on purpose: the queue read (useRefundRequests) is
 * what proves money is waiting, and a failed name lookup must never fail it.
 * Each part is read on its own and caught on its own, so a refused read reads
 * as "could not be read" for that part only (refundRequestNames.ts).
 *
 * Online-only site-admin data, like the queue: direct reads are correct here.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/services/database/supabaseClient';
import { loadShowsByIds } from '@/features/payments/usePlatformPayoutLedger';
import { personName } from '@/hooks/entryDisplayNames';
import { chunk, ID_CHUNK_SIZE } from '@/utils/chunkIds';
import type { RefundNameLookup } from './refundRequestNames';
import type { RefundRequest } from './refundRequestsPresentation';

interface NamedPerson {
  first_name: string | null;
  last_name: string | null;
}

interface CartNameRow {
  id: string;
  exhibitor: { person: NamedPerson | null } | null;
}

interface EntryNameRow {
  id: string;
  handler: string | null;
  dog: { owner: NamedPerson | null } | null;
}

function unique(values: (string | null)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].sort();
}

/**
 * Every row of `table` whose id is in `ids`, read in batches so a long backlog
 * never builds an oversized URL or hits the response cap (Codex review on
 * #4625). Any batch failing fails the part: a partial read would make names
 * that exist look gone.
 */
async function readByIds<T>(
  table: 'entry_carts' | 'entry_payment_links' | 'entries',
  select: string,
  ids: string[]
): Promise<T[] | null> {
  const rows: T[] = [];
  for (const batch of chunk(ids, ID_CHUNK_SIZE)) {
    const { data, error } = await supabase.from(table).select(select).in('id', batch);
    if (error) return null;
    rows.push(...((data ?? []) as unknown as T[]));
  }
  return rows;
}

async function readShows(ids: string[]): Promise<RefundNameLookup['shows']> {
  if (ids.length === 0) return new Map();
  try {
    const rows = await loadShowsByIds(ids);
    return new Map(rows.map(row => [row.id, { name: row.name, clubName: row.club?.name ?? null }]));
  } catch {
    return null;
  }
}

async function readCarts(ids: string[]): Promise<RefundNameLookup['carts']> {
  if (ids.length === 0) return new Map();
  const rows = await readByIds<CartNameRow>(
    'entry_carts',
    'id, exhibitor:exhibitor_profiles(person:people!exhibitor_profiles_person_id_fkey(first_name, last_name))',
    ids
  );
  if (!rows) return null;
  return new Map(rows.map(row => [row.id, personName(row.exhibitor?.person)]));
}

/**
 * A payment link names no exhibitor, only `entry_ids` (no FK). Its entries are
 * named by the rule Entry Management uses for the exhibitor (entryOwnerName):
 * the dog's owner, else the typed handler text a mail-in entry carries.
 */
async function readLinks(ids: string[]): Promise<RefundNameLookup['links']> {
  if (ids.length === 0) return new Map();
  const linkRows = await readByIds<{ id: string; entry_ids: string[] | null }>(
    'entry_payment_links',
    'id, entry_ids',
    ids
  );
  if (!linkRows) return null;
  const entryIds = unique(linkRows.flatMap(link => link.entry_ids ?? []));
  const entries = await readByIds<EntryNameRow>(
    'entries',
    'id, handler, dog:dogs(owner:people!dogs_owner_id_fkey(first_name, last_name))',
    entryIds
  );
  if (!entries) return null;
  const names = new Map<string, string | null>(
    entries.map(entry => [entry.id, personName(entry.dog?.owner) || entry.handler?.trim() || null])
  );
  return new Map(
    linkRows.map(link => [link.id, unique((link.entry_ids ?? []).map(id => names.get(id) ?? null))])
  );
}

export async function fetchRefundRequestNames(
  requests: readonly RefundRequest[]
): Promise<RefundNameLookup> {
  const [shows, carts, links] = await Promise.all([
    readShows(unique(requests.map(r => r.showId))),
    readCarts(unique(requests.map(r => r.cartId))).catch(() => null),
    readLinks(unique(requests.map(r => r.paymentLinkId))).catch(() => null),
  ]);
  return { shows, carts, links };
}

export const REFUND_REQUEST_NAMES_QUERY_KEY = ['admin', 'refund-request-names'] as const;

/** `data` is undefined while the names are read; never an error (each part is caught). */
export function useRefundRequestNames(requests: readonly RefundRequest[] | undefined) {
  const ids = (requests ?? []).map(r => r.id).sort();
  return useQuery({
    queryKey: [...REFUND_REQUEST_NAMES_QUERY_KEY, ids],
    queryFn: () => fetchRefundRequestNames(requests ?? []),
    enabled: ids.length > 0,
    staleTime: 5 * 60_000,
  });
}
