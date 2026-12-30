import { randomUUID } from 'node:crypto';
import { getIsolatedAdminClient } from '../helpers/isolatedFixtures';

/**
 * A disposable random-draw show for `randomDrawJourney.spec.ts` (MYK9-3775): the seeded Heartland
 * show cloned with one trial and one class that has a single spot, entries open now. Its own show,
 * so the draw, its one-per-show record and the counts never depend on another spec's entries.
 * Service role, isolated target only (`getIsolatedAdminClient` refuses any other host).
 */

const SOURCE_SHOW_ID = 'dededede-0000-0000-0000-000000000010';
const SOURCE_TRIAL_ID = 'dededede-0000-0000-0000-000000000023';
const SOURCE_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000037';

export interface DrawShow {
  showId: string;
  classId: string;
}

export interface DrawRequestRow {
  dog_id: string;
  joined_via: string;
  status: string;
  draw_position: number | null;
  waitlist_entry_id: string | null;
}

/** A calendar day `offset` days from today, stored as the shows table stores it (midnight UTC). */
function day(offset: number): string {
  const date = new Date(Date.now() + offset * 24 * 60 * 60 * 1000);
  return `${date.toISOString().slice(0, 10)}T00:00:00+00:00`;
}

async function one(table: string, id: string): Promise<Record<string, unknown>> {
  const { data, error } = await getIsolatedAdminClient()
    .from(table)
    .select('*')
    .eq('id', id)
    .single();
  if (error || !data) throw new Error(`Seed drift: ${table} ${id}: ${error?.message}`);
  return data as Record<string, unknown>;
}

async function insert(table: string, row: Record<string, unknown>): Promise<void> {
  const { error } = await getIsolatedAdminClient().from(table).insert(row);
  if (error) throw new Error(`Could not create the draw fixture's ${table}: ${error.message}`);
}

/** Records the show id first, so a later insert that fails still leaves `removeDrawShow` to run. */
export async function createDrawShow(fixture: DrawShow, name: string): Promise<void> {
  const [show, trial, cls] = await Promise.all([
    one('shows', SOURCE_SHOW_ID),
    one('trials', SOURCE_TRIAL_ID),
    one('classes', SOURCE_CLASS_ID),
  ]);
  fixture.showId = randomUUID();
  fixture.classId = randomUUID();
  const trialId = randomUUID();
  await insert('shows', {
    ...show,
    id: fixture.showId,
    name,
    status: 'published',
    entry_method: 'random_draw',
    start_date: day(40),
    end_date: day(40),
    // Open ten days already, so the draw period can end two days back and still be 7 days long.
    entry_open_date: day(-10),
    entry_close_date: day(20),
    draw_close_date: null,
    draw_close_time: null,
    waitlist_auto_offer: false,
    results_released_at: null,
    published_premium_at: null,
    published_premium_path: null,
    published_premium_url: null,
    published_premium_version: null,
    premium_publish_version: 0,
    version: 1,
  });
  await insert('trials', { ...trial, id: trialId, show_id: fixture.showId, date: day(40) });
  await insert('classes', {
    ...cls,
    id: fixture.classId,
    trial_id: trialId,
    max_entries: 1,
    allow_waitlist: true,
    status: 'upcoming',
  });
}

/**
 * Ends the draw period two days back; entries stay open. Two, not one: the day is UTC here and ends
 * at 23:59 in the show's zone, so "yesterday" is still running there every evening in the US.
 */
export async function endDrawPeriod(showId: string): Promise<void> {
  const { error } = await getIsolatedAdminClient()
    .from('shows')
    .update({ draw_close_date: day(-2) })
    .eq('id', showId);
  if (error) throw new Error(`Could not end the draw period: ${error.message}`);
}

export async function drawRequests(showId: string): Promise<DrawRequestRow[]> {
  const { data, error } = await getIsolatedAdminClient()
    .from('entry_draw_requests')
    .select('dog_id, joined_via, status, draw_position, waitlist_entry_id')
    .eq('show_id', showId);
  if (error) throw new Error(`Could not read draw requests: ${error.message}`);
  return (data ?? []) as DrawRequestRow[];
}

export async function liveEntries(showId: string) {
  const { data, error } = await getIsolatedAdminClient()
    .from('entries')
    .select('dog_id, entry_status, payment_status')
    .eq('show_id', showId)
    .is('deleted_at', null);
  if (error) throw new Error(`Could not read entries: ${error.message}`);
  return data ?? [];
}

export async function waitlist(classId: string) {
  const { data, error } = await getIsolatedAdminClient()
    .from('waitlist_entries')
    .select('dog_id, status, position, joined_via')
    .eq('class_id', classId)
    .order('position', { ascending: true });
  if (error) throw new Error(`Could not read the wait list: ${error.message}`);
  return data ?? [];
}

/**
 * Takes the show out of every later spec's way. The entries are deleted outright: a soft-deleted
 * entry of a soft-deleted show still lists in the exhibitor's offline My Shows, which failed
 * `offline-cold-boot.spec.ts` when it ran next. The show itself is soft-deleted, because the draw
 * leaves rows (run, forms) that have no delete path, and a deleted show is hidden from every list.
 */
export async function removeDrawShow({ showId, classId }: DrawShow): Promise<void> {
  if (!showId) return;
  const client = getIsolatedAdminClient();
  const deleted_at = new Date().toISOString();
  const results = [
    await client.from('waitlist_entries').delete().eq('class_id', classId),
    await client.from('entry_draw_requests').delete().eq('show_id', showId),
    await client.from('entries').delete().eq('show_id', showId),
    await client.from('shows').update({ deleted_at }).eq('id', showId),
  ];
  const failed = results.find(result => result.error);
  if (failed?.error) throw new Error(`Could not remove the draw show: ${failed.error.message}`);
}
