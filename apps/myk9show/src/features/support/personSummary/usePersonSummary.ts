/**
 * MYK9-2400: the reads behind the person summary. One query per section, so a section that
 * fails says so on its own and never reads as "none". Every read goes through an existing
 * source and the site admin's own row access; nothing here widens what an admin can see.
 */
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { fetchFinancialReportForms } from '@/features/financial/financialReportForms';
import {
  fetchShowEmailDeliveryHistoryForRecipients,
  normalizeRecipientEmails,
} from '@/features/email-delivery-history/recipientsHistory';
import type { EmailDeliverySupabaseClient } from '@/features/email-delivery-history/api';
import {
  normalizeEmailDeliveryRow,
  type EmailDeliveryHistoryRow,
} from '@/features/email-delivery-history/readModel';
import { listSupportTickets } from '../supportTickets';
import {
  collectClientErrors,
  groupEntriesByShow,
  limitShows,
  summarizePersonMoney,
  type PersonSummaryEntry,
  type PersonSummaryShow,
} from './personSummaryModel';

/** PostgREST returns at most this many rows; reaching it means there may be more. */
export const SUMMARY_ROW_CAP = 1000;
const EMAILS_PER_SHOW = 5;

export interface PersonSummaryTarget {
  personId: string;
  email: string | null;
}

export const summaryKey = (personId: string, section: string, ...rest: unknown[]) =>
  ['admin-person-summary', personId, section, ...rest] as const;

// The admin's reads are fresh every time the tab opens: a ticket or payment may have just landed.
export const FRESH = { staleTime: 0, gcTime: 0, refetchOnMount: 'always', retry: false } as const;

/**
 * The person's sign-in id, read from the person record (the roster does not carry it). A failed
 * read throws, so the section says so; only a person with no account answers null.
 */
export async function fetchPersonAuthUserId(personId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('people')
    .select('auth_user_id')
    .eq('id', personId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.auth_user_id as string | null | undefined) ?? null;
}

export interface SummaryDog {
  id: string;
  name: string;
  breed: string | null;
}

export function usePersonDogs(personId: string) {
  return useQuery({
    queryKey: summaryKey(personId, 'dogs'),
    ...FRESH,
    queryFn: async (): Promise<{ dogs: SummaryDog[]; capped: boolean }> => {
      const { data, error } = await supabase
        .from('dogs')
        .select('id, name, call_name, breed')
        .or(`owner_id.eq.${personId},co_owner_id.eq.${personId}`)
        .is('deleted_at', null)
        .order('name')
        .limit(SUMMARY_ROW_CAP);
      if (error) throw new Error(error.message);
      const dogs = (data ?? []).map(dog => ({
        id: dog.id,
        name: dog.call_name || dog.name || 'Unnamed dog',
        breed: dog.breed ?? null,
      }));
      return { dogs, capped: dogs.length >= SUMMARY_ROW_CAP };
    },
  });
}

export function usePersonEntries(personId: string, dogIds: readonly string[] | undefined) {
  return useQuery({
    queryKey: summaryKey(personId, 'entries', dogIds ?? []),
    ...FRESH,
    // The dog list comes first: a dog's entries are the person's entries.
    enabled: dogIds !== undefined,
    queryFn: async () => {
      const filters = [`handler_id.eq.${personId}`];
      if (dogIds && dogIds.length > 0) filters.push(`dog_id.in.(${dogIds.join(',')})`);
      const { data, error } = await supabase
        .from('entries')
        .select('id, show_id, entry_status, payment_status')
        .or(filters.join(','))
        .is('deleted_at', null)
        .limit(SUMMARY_ROW_CAP);
      if (error) throw new Error(error.message);
      const entries: PersonSummaryEntry[] = (data ?? [])
        .flatMap(row => (row.show_id ? [row] : []))
        .map(row => ({
          id: row.id,
          showId: row.show_id as string,
          entryStatus: row.entry_status ?? null,
          paymentStatus: row.payment_status ?? null,
        }));
      // A show where they once entered stays in the summary after every entry is removed:
      // the Financial Report keeps that show's payments and refunds.
      const { data: enrollments, error: enrollmentError } = await supabase
        .from('enrollments')
        .select('show_id')
        .eq('handler_id', personId)
        .limit(SUMMARY_ROW_CAP);
      if (enrollmentError) throw new Error(enrollmentError.message);
      const showIds = [
        ...new Set([
          ...entries.map(entry => entry.showId),
          ...(enrollments ?? []).flatMap(row => (row.show_id ? [row.show_id] : [])),
        ]),
      ];
      let shows: PersonSummaryShow[] = [];
      if (showIds.length > 0) {
        const { data: showRows, error: showError } = await supabase
          .from('shows')
          .select('id, name, start_date')
          .in('id', showIds);
        if (showError) throw new Error(showError.message);
        shows = (showRows ?? []).map(show => ({
          id: show.id,
          name: show.name,
          startDate: show.start_date ?? null,
        }));
      }
      const groups = groupEntriesByShow(entries, shows, showIds);
      return { groups, entryCount: entries.length, capped: entries.length >= SUMMARY_ROW_CAP };
    },
  });
}

type EntryGroups = ReturnType<typeof groupEntriesByShow>;

export function usePersonMoney(personId: string, groups: EntryGroups | undefined) {
  const { shows, omitted } = limitShows(groups ?? []);
  const query = useQuery({
    queryKey: summaryKey(
      personId,
      'money',
      shows.map(show => show.id)
    ),
    ...FRESH,
    enabled: groups !== undefined,
    queryFn: async () => {
      // The Financial Report's own read, once per show; one failed show fails the section.
      const reads = await Promise.all(shows.map(show => fetchFinancialReportForms(show.id)));
      return summarizePersonMoney(
        reads.map(read => read.rows),
        personId
      );
    },
  });
  return { ...query, omitted };
}

export interface SummaryEmail extends EmailDeliveryHistoryRow {
  showName: string;
}

export function usePersonEmails(
  personId: string,
  email: string | null,
  groups: EntryGroups | undefined
) {
  const { shows, omitted } = limitShows(groups ?? []);
  const emails = normalizeRecipientEmails([email]);
  const query = useQuery({
    queryKey: summaryKey(
      personId,
      'emails',
      emails,
      shows.map(show => show.id)
    ),
    ...FRESH,
    enabled: groups !== undefined && emails.length > 0,
    queryFn: async (): Promise<SummaryEmail[]> => {
      // The Messages page's own read (same function, same labels), narrowed to this address.
      const pages = await Promise.all(
        shows.map(async show => {
          const page = await fetchShowEmailDeliveryHistoryForRecipients({
            supabase: supabase as unknown as EmailDeliverySupabaseClient,
            showId: show.id,
            recipientEmails: emails,
            limit: EMAILS_PER_SHOW,
          });
          return page.rows.map(row => ({ ...normalizeEmailDeliveryRow(row), showName: show.name }));
        })
      );
      return pages.flat().sort((a, b) => (a.attemptedAt < b.attemptedAt ? 1 : -1));
    },
  });
  return { ...query, omitted, hasEmail: emails.length > 0 };
}

export function usePersonTickets(personId: string) {
  return useQuery({
    queryKey: summaryKey(personId, 'tickets'),
    ...FRESH,
    queryFn: async () => {
      const authUserId = await fetchPersonAuthUserId(personId);
      if (!authUserId) return { hasAccount: false, tickets: [], errors: [] };
      const tickets = await listSupportTickets(undefined, { ownerId: authUserId });
      return { hasAccount: true, tickets, errors: collectClientErrors(tickets) };
    },
  });
}
