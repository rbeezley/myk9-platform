/** The drain's reads (MYK9-2124): each throws on a failed read, so a job is never skipped on a guess. */
import type {
  EmailLogRow,
  LifecycleEmailSupabaseClient,
  QueryResult,
} from './lifecycle-email-shared.ts';
import type { ShowChangedShow } from './lifecycle-email-showChanged.ts';

const SHOW_SELECT =
  'id, name, status, deleted_at, secretary_email, venue_name, location, address, city, state, zip_code, trials(name, date, deleted_at), clubs(authorized_at)';

export interface AttemptRow {
  attempted_at: string;
  email_log_id: string | null;
  resend_message_id: string | null;
  status: string;
}

export async function loadAttempts(
  supabase: LifecycleEmailSupabaseClient,
  jobId: string
): Promise<AttemptRow[]> {
  const { data, error } = (await supabase
    .from('show_lifecycle_email_attempts')
    .select('attempted_at, email_log_id, resend_message_id, status')
    .eq('job_id', jobId)) as QueryResult<AttemptRow[]>;
  if (error) throw new Error('Failed to load email attempts');
  return data ?? [];
}

export async function loadShow(
  supabase: LifecycleEmailSupabaseClient,
  showId: string
): Promise<ShowChangedShow | null> {
  const { data, error } = (await supabase
    .from('shows')
    .select(SHOW_SELECT)
    .eq('id', showId)
    .single()) as QueryResult<ShowChangedShow>;
  // A missing show is a skip; a failed read must not read as one.
  if (error && !data) {
    const code = (error as { code?: string }).code;
    if (code === 'PGRST116') return null;
    throw new Error('Failed to load show');
  }
  return data;
}

export async function stepIsEnabled(
  supabase: LifecycleEmailSupabaseClient,
  showId: string,
  stepType: string
): Promise<boolean> {
  const { data, error } = (await supabase
    .from('show_lifecycle_email_steps')
    .select('is_enabled')
    .eq('show_id', showId)
    .eq('step_type', stepType)) as QueryResult<Array<{ is_enabled: boolean }>>;
  // A failed read must not read as "switched off": leave the job for the next drain.
  if (error) throw new Error('Failed to load email step');
  return data?.[0]?.is_enabled === true;
}

export async function resolveCurrentEmail(
  supabase: LifecycleEmailSupabaseClient,
  personId: string
): Promise<string | null> {
  const { data, error } = (await supabase
    .from('people')
    .select('email, deleted_at')
    .eq('id', personId)) as QueryResult<Array<{ email: string | null; deleted_at: string | null }>>;
  // A failed read must not read as "no email": leave the job for the next drain.
  if (error) throw new Error('Failed to load the recipient');
  const person = data?.[0];
  if (!person || person.deleted_at) return null;
  return person.email?.trim() || null;
}

export async function personHasLiveEntry(
  supabase: LifecycleEmailSupabaseClient,
  showId: string,
  personId: string
): Promise<boolean> {
  const { data, error } = await supabase.rpc('show_person_has_live_entry', {
    p_show_id: showId,
    p_person_id: personId,
  });
  if (error) throw new Error('Failed to check the recipient');
  return data === true;
}

/**
 * The job's earlier sent delivery, if any (MYK9-2426). Unlike findExistingDelivery, a failed
 * read throws: "could not read" must not pass for "never sent", or the drain sends twice.
 */
export async function loadSentDelivery(
  supabase: LifecycleEmailSupabaseClient,
  jobId: string
): Promise<EmailLogRow | null> {
  const { data, error } = (await supabase
    .from('email_log')
    .select('id, resend_message_id, status, created_at')
    .eq('related_id', jobId)
    .in('status', ['sent', 'delivered'])
    .order('created_at', { ascending: false })) as QueryResult<EmailLogRow[]>;
  if (error) throw new Error('Failed to load the delivery history');
  return data?.[0] ?? null;
}
