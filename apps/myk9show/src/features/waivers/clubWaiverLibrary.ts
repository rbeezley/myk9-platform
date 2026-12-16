/**
 * MYK9-3064 (part 3b-2): the club's waiver library as the show's "Club waivers" settings card
 * reads and changes it (Richard, 2026-12-15: picked in the show's settings cards, saved right
 * away, like Day-of entries; a cloned show copies its picks).
 *
 * The library belongs to the club, so a waiver written once is offered at every show of that
 * club. Saving an edit never overwrites: the server adds the next version, and everyone who
 * accepted an earlier version keeps it on file and is not asked again (Richard, option A).
 */
import { supabase } from '@/lib/supabase';

export interface LibraryWaiver {
  waiverId: string;
  retired: boolean;
  /** This show asks new entrants to accept it. */
  requiredHere: boolean;
  versionId: string;
  version: number;
  title: string;
  body: string;
  changedAt: string;
  changedByName: string | null;
  /** Names of the shows not yet over that require it. */
  openShows: string[];
  /** Live entries at those shows whose dog has the CURRENT version on file. */
  entriesOnCurrentVersion: number;
}

export interface ClubWaiverLibrary {
  /** False until every entry path enforces waivers: the card stays hidden. */
  available: boolean;
  clubId: string | null;
  /** The caller may add, edit and retire waivers (not only pick them for this show). */
  canEditLibrary: boolean;
  waivers: LibraryWaiver[];
}

interface LibraryRow {
  waiver_id: string;
  retired: boolean;
  required_here: boolean;
  version_id: string;
  version: number;
  title: string;
  body: string;
  changed_at: string;
  changed_by_name: string | null;
  open_shows: string[] | null;
  entries_on_current_version: number | string | null;
}

interface LibraryPayload {
  available?: boolean;
  club_id?: string | null;
  can_edit_library?: boolean;
  waivers?: LibraryRow[] | null;
}

const UNAVAILABLE: ClubWaiverLibrary = {
  available: false,
  clubId: null,
  canEditLibrary: false,
  waivers: [],
};

export const clubWaiverLibraryKey = (showId: string) =>
  ['shows', showId, 'club-waiver-library'] as const;

export async function fetchClubWaiverLibrary(showId: string): Promise<ClubWaiverLibrary> {
  const { data, error } = await supabase.rpc('get_club_waiver_library', { p_show_id: showId });
  // Before its migration is live the function does not exist: the feature is simply not here yet.
  if (error?.code === 'PGRST202') return UNAVAILABLE;
  if (error) throw error;
  const payload = (data ?? {}) as LibraryPayload;
  return {
    available: payload.available === true,
    clubId: payload.club_id ?? null,
    canEditLibrary: payload.can_edit_library === true,
    waivers: (payload.waivers ?? []).map(row => ({
      waiverId: row.waiver_id,
      retired: row.retired,
      requiredHere: row.required_here,
      versionId: row.version_id,
      version: row.version,
      title: row.title,
      body: row.body,
      changedAt: row.changed_at,
      changedByName: row.changed_by_name,
      openShows: row.open_shows ?? [],
      entriesOnCurrentVersion: Number(row.entries_on_current_version ?? 0),
    })),
  };
}

/** Replace the show's required waivers with exactly these. An empty list turns the requirement off. */
export async function setShowWaivers(showId: string, waiverIds: readonly string[]): Promise<void> {
  const { error } = await supabase.rpc('set_show_waivers', {
    p_show_id: showId,
    p_waiver_ids: [...waiverIds],
  });
  if (error) throw error;
}

export interface SavedWaiver {
  waiverId: string;
  version: number;
  createdNewVersion: boolean;
}

/** Add a waiver (no `waiverId`) or save an edit as its next version. */
export async function saveClubWaiver(input: {
  clubId: string;
  waiverId: string | null;
  /** An edit: the version the editor was opened on. The server refuses if a newer one exists. */
  baseVersionId?: string | null;
  title: string;
  body: string;
}): Promise<SavedWaiver> {
  const { data, error } = await supabase.rpc('save_club_waiver', {
    p_club_id: input.clubId,
    // The RPC takes NULL for a new waiver; the generated type says string.
    p_waiver_id: input.waiverId as string,
    p_title: input.title,
    p_body: input.body,
    ...(input.baseVersionId ? { p_base_version_id: input.baseVersionId } : {}),
  });
  if (error) throw error;
  const saved = (data ?? {}) as {
    waiver_id?: string;
    version?: number;
    created_new_version?: boolean;
  };
  return {
    waiverId: saved.waiver_id ?? input.waiverId ?? '',
    version: Number(saved.version ?? 0),
    createdNewVersion: saved.created_new_version === true,
  };
}

export async function retireClubWaiver(waiverId: string): Promise<void> {
  const { error } = await supabase.rpc('retire_club_waiver', { p_waiver_id: waiverId });
  if (error) throw error;
}

/** "Topeka Trial", "Topeka Trial, Winter Trial", "A, B, C and 2 more". */
function listShows(names: readonly string[]): string {
  const shown = names.slice(0, 3).join(', ');
  const more = names.length - 3;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

/**
 * The warning above "Save as version N" (Richard's safeguard 2: the second part must read exactly
 * "41 existing entries will continue to have only version 3 on file. They will not be asked to
 * accept version 4.").
 */
export function editWarningText(waiver: LibraryWaiver): string {
  const next = waiver.version + 1;
  const shows = waiver.openShows;
  let where: string;
  if (shows.length === 0) {
    where =
      'No open show requires this waiver, so saving changes only what shows that pick it later ask for.';
  } else {
    const which =
      shows.length === 1
        ? 'the open show'
        : shows.length === 2
          ? 'both open shows'
          : `all ${shows.length} open shows`;
    where = `Saving changes what new entrants see at ${which} that ${shows.length === 1 ? 'requires' : 'require'} this waiver (${listShows(shows)}).`;
  }
  const count = waiver.entriesOnCurrentVersion;
  if (count <= 0) return where;
  const kept =
    count === 1
      ? `1 existing entry will continue to have only version ${waiver.version} on file. It will not be asked to accept version ${next}.`
      : `${count} existing entries will continue to have only version ${waiver.version} on file. They will not be asked to accept version ${next}.`;
  return `${where} ${kept}`;
}

/** "Changed 2 Dec by Laura M. Required at 2 open shows." */
export function waiverStatusLine(waiver: LibraryWaiver, now: Date = new Date()): string {
  const changed = new Date(waiver.changedAt);
  const sameYear = changed.getFullYear() === now.getFullYear();
  const date = changed.toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
  const by = waiver.changedByName ? ` by ${waiver.changedByName}` : '';
  const shows = waiver.openShows.length;
  const use =
    shows === 0
      ? 'Not used by any open show.'
      : `Required at ${shows} open ${shows === 1 ? 'show' : 'shows'}.`;
  return `${waiver.version === 1 ? 'Added' : 'Changed'} ${date}${by}. ${use}`;
}
