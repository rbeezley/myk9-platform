/**
 * MYK9-3095: an exhibitor's optional note to the show secretary, written on the Payment step and
 * read in Entry Management. One note per exhibitor (person) per show, in show_exhibitor_notes.
 *
 * ONLINE-ONLY by decision: the note is not show-day data, so it is read straight from PostgREST,
 * like the entry-form enrichment Entry Management already reads online. RLS lets the author and
 * that show's staff read it; every write goes through `set_show_exhibitor_note`, which only ever
 * writes the caller's own note.
 */
import { supabase } from '@/services/database/supabaseClient';

/** The longest note the server accepts (show_exhibitor_notes_note_length). */
export const EXHIBITOR_NOTE_MAX_LENGTH = 500;

export const EXHIBITOR_NOTE_SAVE_FAILED_MESSAGE =
  'We could not save your note to the secretary. Nothing was entered or charged. Check your connection, then try again.';
export const EXHIBITOR_NOTE_TOO_LONG_MESSAGE = `Keep your note to the secretary to ${EXHIBITOR_NOTE_MAX_LENGTH} characters.`;

export interface ExhibitorNote {
  note: string;
  updatedAt: string;
}

interface NoteRow {
  person_id: string;
  note: string;
  updated_at: string;
}

/** The signed-in exhibitor's own note for this show, or null when there is none. */
export async function fetchOwnExhibitorNote(
  showId: string,
  personId: string
): Promise<string | null> {
  const { data, error } = await supabase
    .from('show_exhibitor_notes')
    .select('note, updated_at')
    .eq('show_id', showId)
    .eq('person_id', personId)
    .order('updated_at', { ascending: false })
    .limit(1);
  if (error) throw error;
  return data?.[0]?.note ?? null;
}

/** Save (or, when blank, remove) the signed-in exhibitor's note. Returns what was saved. */
export async function saveOwnExhibitorNote(showId: string, note: string): Promise<string | null> {
  const { data, error } = await supabase.rpc('set_show_exhibitor_note', {
    p_show_id: showId,
    p_note: note,
  });
  if (error) throw error;
  return data ?? null;
}

/**
 * Every note the caller may read for this show, by the person who wrote it. Staff read them all;
 * anyone else reads only their own. Newest wins when a person merge left two.
 */
export async function fetchShowExhibitorNotes(showId: string): Promise<Map<string, ExhibitorNote>> {
  const { data, error } = await supabase
    .from('show_exhibitor_notes')
    .select('person_id, note, updated_at')
    .eq('show_id', showId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return notesByPerson((data ?? []) as NoteRow[]);
}

export function notesByPerson(rows: readonly NoteRow[]): Map<string, ExhibitorNote> {
  const byPerson = new Map<string, ExhibitorNote>();
  for (const row of rows) {
    const current = byPerson.get(row.person_id);
    if (!current || row.updated_at > current.updatedAt) {
      byPerson.set(row.person_id, { note: row.note, updatedAt: row.updated_at });
    }
  }
  return byPerson;
}
