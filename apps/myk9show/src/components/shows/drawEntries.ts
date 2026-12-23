/**
 * MYK9-3412: every entry waiting for a show's random draw, for the secretary to check before the one
 * draw runs. All of them are read (the secretary attests the list is complete), in pages.
 */
import { supabase } from '@/lib/supabase';

const PAGE_SIZE = 1000;
/** Keeps each `.in(...)` filter short enough for a request URL. */
const LOOKUP_CHUNK = 100;

export interface DrawEntry {
  id: string;
  classId: string;
  className: string;
  trialName: string;
  dogName: string;
  ownerName: string;
  mailed: boolean;
  /** False when the draw will skip it: its class or trial is cancelled, started or finished. */
  drawable: boolean;
  /** The dog's record was deleted, so the draw will skip this entry. */
  dogGone: boolean;
}

export const drawEntriesKey = (showId: string) => ['entry-draw-entries', showId] as const;

/** Changes whenever an entry joins or leaves the list, so an old "I checked this" never carries over. */
export const drawEntriesSignature = (entries: DrawEntry[]) =>
  entries
    .map(e => e.id)
    .sort()
    .join(',');

async function readRequests(showId: string) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('entry_draw_requests')
      .select('id, class_id, dog_id, joined_via')
      .eq('show_id', showId)
      .eq('status', 'requested')
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

const chunks = (ids: string[]) =>
  Array.from({ length: Math.ceil(ids.length / LOOKUP_CHUNK) }, (_, i) =>
    ids.slice(i * LOOKUP_CHUNK, (i + 1) * LOOKUP_CHUNK)
  );

async function readClasses(ids: string[]) {
  const pages = await Promise.all(
    chunks(ids).map(async chunk => {
      const { data, error } = await supabase
        .from('classes')
        .select('id, name, status, trials(name, status)')
        .in('id', chunk);
      if (error) throw error;
      return data ?? [];
    })
  );
  return new Map(pages.flat().map(c => [c.id, c]));
}

async function readDogs(ids: string[]) {
  const pages = await Promise.all(
    chunks(ids).map(async chunk => {
      const { data, error } = await supabase
        .from('dogs')
        .select('id, call_name, name, owner:people!dogs_owner_id_fkey(first_name, last_name)')
        .in('id', chunk);
      if (error) throw error;
      return data ?? [];
    })
  );
  return new Map(pages.flat().map(d => [d.id, d]));
}

export async function readDrawEntries(showId: string): Promise<DrawEntry[]> {
  const requests = await readRequests(showId);
  if (requests.length === 0) return [];
  const [classes, dogs] = await Promise.all([
    readClasses([...new Set(requests.map(r => r.class_id))]),
    readDogs([...new Set(requests.map(r => r.dog_id))]),
  ]);
  return requests
    .map(r => {
      const cls = classes.get(r.class_id);
      const dog = dogs.get(r.dog_id);
      return {
        id: r.id,
        classId: r.class_id,
        className: cls?.name ?? 'A class',
        trialName: cls?.trials?.name ?? '',
        dogName: dog?.call_name || dog?.name || 'A dog',
        ownerName: [dog?.owner?.first_name, dog?.owner?.last_name].filter(Boolean).join(' '),
        mailed: r.joined_via === 'mail_in',
        // The statuses the draw enters a dog into (private.entry_draw_class_enterable). A class or dog
        // that cannot be read has been deleted, and the draw skips those too.
        drawable:
          ['upcoming', 'setup'].includes(cls?.status ?? '') && cls?.trials?.status === 'upcoming',
        dogGone: dog === undefined,
      };
    })
    .sort(
      (a, b) =>
        a.trialName.localeCompare(b.trialName) ||
        a.className.localeCompare(b.className) ||
        a.classId.localeCompare(b.classId) ||
        a.dogName.localeCompare(b.dogName)
    );
}
