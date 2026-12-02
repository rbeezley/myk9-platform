// Show-related database queries
// SELECT functions read from the replication store (IndexedDB) with PostgREST fallback.
import type { DatabaseError } from '../supabaseClient';
import { replicatedShowsTable } from '@/services/replication/ReplicatedShowsTable';
import { replicatedClubsTable } from '@/services/replication/ReplicatedClubsTable';
import { replicatedTrialsTable } from '@/services/replication/ReplicatedTrialsTable';
import { replicatedClassesTable } from '@/services/replication/ReplicatedClassesTable';
import { replicatedJudgeAssignmentsTable } from '@/services/replication/ReplicatedJudgeAssignmentsTable';
import { mapReplicatedShowToDbRow } from '@/services/mappers/showMappers';
import { buildMapFromArray } from '../_shared/maps';
import { withReplicationFallback } from '../_shared/replication-fallback';
import { readWithReplicationFallback } from '../_shared/read-shape';
import { joinRowsOrEmpty, rowsOrThrow } from '../_shared/readRows';
import { hasAuthenticatedSession } from '../_shared/session';
import type { ReplicatedShow } from '@/services/replication/ReplicatedShowsTable';
import type { ReplicatedClub } from '@/services/replication/ReplicatedClubsTable';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import type { ReplicatedJudgeAssignment } from '@/services/replication/ReplicatedJudgeAssignmentsTable';
import {
  postgrestGetAllShows,
  postgrestGetShowById,
  postgrestGetShowsByClub,
  postgrestGetShowsByDateRange,
  postgrestGetShowsByStatus,
  postgrestGetShowStatistics,
  postgrestGetUpcomingShows,
  postgrestGetPublicShows,
  postgrestGetSecretaryShows,
  postgrestSearchShows,
} from './reads.postgrest';

// ---------------------------------------------------------------------------
// Helpers — batch-load related data into Maps to avoid N+1 reads
// ---------------------------------------------------------------------------

const EMPTY_JUDGE_MAP = new Map<string, ReplicatedJudgeAssignment[]>();
const EMPTY_CLASSES_MAP = new Map<string, ReplicatedClass[]>();

// Every loader below throws on a failed device read instead of taking getAll()'s
// []: an empty join reads as fact ("no judges", "no classes") on the show list
// and in the show store. Every caller runs inside withReplicationFallback, so
// the throw falls back to the server, and offline it surfaces as an error
// (MYK9-774).
const unreadable = (what: string) => `Could not read ${what} on this device`;

async function loadAllShows(): Promise<ReplicatedShow[]> {
  const shows = await rowsOrThrow(replicatedShowsTable.getAllWithStatus(), unreadable('shows'));
  return shows.sort((a, b) => new Date(a.startDate).getTime() - new Date(b.startDate).getTime());
}

async function loadClubsMap(): Promise<Map<string, ReplicatedClub>> {
  // A join: club labels on shows (see joinRowsOrEmpty); the show rows and their
  // unsynced edits must not be dropped for a missing club name.
  const clubs = await joinRowsOrEmpty(
    rowsOrThrow(replicatedClubsTable.getAllWithStatus(), unreadable('clubs')),
    'club labels'
  );
  return buildMapFromArray(clubs, c => c.id);
}

async function loadTrialsByShowMap(): Promise<Map<string, ReplicatedTrial[]>> {
  const trials = await rowsOrThrow(replicatedTrialsTable.getAllWithStatus(), unreadable('trials'));
  // Date order per show, as getTrialsByShow() returned it.
  trials.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const map = new Map<string, ReplicatedTrial[]>();
  for (const t of trials) {
    if (t.showId) {
      const list = map.get(t.showId) ?? [];
      list.push(t);
      map.set(t.showId, list);
    }
  }
  return map;
}

async function loadClassesByTrialMap(): Promise<Map<string, ReplicatedClass[]>> {
  const classes = await rowsOrThrow(
    replicatedClassesTable.getAllWithStatus(),
    unreadable('classes')
  );
  const map = new Map<string, ReplicatedClass[]>();
  for (const cls of classes) {
    if (cls.trialId) {
      const list = map.get(cls.trialId) ?? [];
      list.push(cls);
      map.set(cls.trialId, list);
    }
  }
  return map;
}

async function loadJudgeAssignmentsByShowMap(): Promise<Map<string, ReplicatedJudgeAssignment[]>> {
  const assignments = await rowsOrThrow(
    replicatedJudgeAssignmentsTable.getAllWithStatus(),
    unreadable('judge assignments')
  );
  const map = new Map<string, ReplicatedJudgeAssignment[]>();
  for (const a of assignments) {
    if (a.showId) {
      const list = map.get(a.showId) ?? [];
      list.push(a);
      map.set(a.showId, list);
    }
  }
  return map;
}

function getJoinedJudgeAssignments(row: unknown): unknown[] {
  if (!row || typeof row !== 'object') return [];
  const assignments = (row as Record<string, unknown>).judge_assignments;
  return Array.isArray(assignments) ? assignments : [];
}

/**
 * Map an array of ReplicatedShow to DB-row-shaped objects using pre-loaded
 * lookup maps. Set `clubDetail` to true for the detailed club sub-object.
 */
function mapShowsWithJoins(
  shows: ReplicatedShow[],
  clubsMap: Map<string, ReplicatedClub>,
  trialsMap: Map<string, ReplicatedTrial[]>,
  classesMap: Map<string, ReplicatedClass[]>,
  judgeAssignmentsMap: Map<string, ReplicatedJudgeAssignment[]>,
  clubDetail = false
): Record<string, unknown>[] {
  return shows.map(show =>
    mapReplicatedShowToDbRow(show, {
      club: show.clubId ? (clubsMap.get(show.clubId) ?? null) : null,
      trials: trialsMap.get(show.id) ?? [],
      classesByTrial: classesMap,
      judgeAssignments: judgeAssignmentsMap.get(show.id) ?? [],
      clubDetail,
    })
  );
}

// ---------------------------------------------------------------------------
// SELECT functions — read from replication store, fallback to PostgREST
// ---------------------------------------------------------------------------

// Get public shows for unauthenticated browse views.
export const getPublicShows = async () => {
  try {
    return await postgrestGetPublicShows();
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Get all shows with club and trial information (excluding soft-deleted).
// An empty local list is checked against the server before it is believed: on
// a fresh device the replica answers `[]` until its first sync lands, and the
// show wizard's clone card vanished on that false empty and reappeared a second
// later, shifting the form by 182px (MYK9-764). Offline, the empty local list
// still stands. Signed-in sessions only: a guest's replica never syncs, so
// verifying for guests would send the whole catalog query on every public
// visit to a page that reads the list.
export const getAllShows = async () =>
  readWithReplicationFallback<Record<string, unknown>[]>({
    replication: async () => {
      const [shows, clubsMap, trialsMap, classesMap, judgeAssignmentsMap] = await Promise.all([
        loadAllShows(),
        loadClubsMap(),
        loadTrialsByShowMap(),
        loadClassesByTrialMap(),
        loadJudgeAssignmentsByShowMap(),
      ]);
      const data = mapShowsWithJoins(shows, clubsMap, trialsMap, classesMap, judgeAssignmentsMap);
      return { data, error: null };
    },
    postgrest: postgrestGetAllShows,
    table: 'show',
    operation: 'select_all_detailed',
    errorData: [],
    verifyOnlineWhenEmpty: await hasAuthenticatedSession(),
  });

/** The classes a trial row carries. PostgREST returns the embed under `class`
 *  (the alias in the select) and the replicated mapper writes the same key, so
 *  one reader serves both shapes. */
function trialClasses(trial: unknown): unknown[] {
  const classes = (trial as Record<string, unknown> | null)?.class;
  return Array.isArray(classes) ? classes : [];
}

/**
 * Fill in classes, per trial, from a server row.
 *
 * Per-trial and not all-or-nothing, because `classes` replicate scoped BY TRIAL:
 * opening one trial syncs its classes and leaves its siblings empty, so partial
 * coverage is the normal state rather than the exception. A whole-show check
 * would see the one populated trial, decide the show was fine, and leave every
 * other trial silently showing nothing.
 *
 * Only EMPTY trials are filled. A trial that already has local classes keeps
 * them, so a warm store is never overwritten by the network, and a trial the
 * server also reports as empty stays empty rather than flip-flopping.
 */
function fillMissingTrialClasses(localTrials: unknown, remoteTrials: unknown): unknown {
  if (!Array.isArray(localTrials) || !Array.isArray(remoteTrials)) return localTrials;

  const remoteById = new Map<string, unknown[]>();
  for (const trial of remoteTrials) {
    const id = (trial as Record<string, unknown> | null)?.id;
    if (typeof id === 'string') remoteById.set(id, trialClasses(trial));
  }

  return localTrials.map(trial => {
    if (trialClasses(trial).length > 0) return trial;

    const id = (trial as Record<string, unknown> | null)?.id;
    const remoteClasses = typeof id === 'string' ? remoteById.get(id) : undefined;
    if (!remoteClasses || remoteClasses.length === 0) return trial;

    return { ...(trial as Record<string, unknown>), class: remoteClasses };
  });
}

const PREMIUM_PUBLISH_COLUMNS = [
  'published_premium_path',
  'published_premium_url',
  'published_premium_at',
  'published_premium_version',
  'own_premium_link',
  // MYK9-2282: the replica keeps the announcement until its next sync, so after Unpublish the
  // signed-in show page would still show it. `{}` content means unpublished; every reader goes
  // through readExperienceSnapshot (MYK9-2285).
  'experience_is_published',
  'experience_published_at',
  'experience_published_style',
  'experience_published_content',
] as const;

// Get show by ID with complete details (excluding soft-deleted)
export const getShowById = async (id: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        const show = await replicatedShowsTable.getShowById(id);
        if (!show) {
          const remote = await postgrestGetShowById(id);
          return {
            data: Array.isArray(remote.data) ? null : remote.data,
            error: remote.error,
          };
        }

        const [club, trials, classesMap, judgeAssignments] = await Promise.all([
          show.clubId ? replicatedClubsTable.getClubById(show.clubId) : Promise.resolve(null),
          loadTrialsByShowMap().then(map => map.get(id) ?? []),
          loadClassesByTrialMap(),
          loadJudgeAssignmentsByShowMap().then(map => map.get(id) ?? []),
        ]);

        const data = mapReplicatedShowToDbRow(show, {
          club,
          trials,
          classesByTrial: classesMap,
          judgeAssignments,
          clubDetail: true,
        });

        try {
          const remote = await postgrestGetShowById(id);
          const remoteJudgeAssignments = getJoinedJudgeAssignments(remote.data);
          data.judge_assignments = remoteJudgeAssignments;
          // MYK9-2041: the replicated show row carries no premium-publish columns (they are
          // RPC-owned), so a signed-in visitor's public page would never offer the published
          // premium. The remote row has them; copy them over.
          const remoteRow = remote.data as Record<string, unknown> | null;
          for (const column of PREMIUM_PUBLISH_COLUMNS) {
            if (remoteRow && column in remoteRow) data[column] = remoteRow[column];
          }

          // Classes replicate scoped BY TRIAL, and only for authenticated
          // sessions, while shows and trials arrive earlier. So a signed-in
          // visitor can hold this show and its trials with none of their
          // classes, or with one trial's classes and not its siblings' — and
          // every consumer reading classes off the show then sees a show that
          // legitimately offers nothing, or offers only part of its schedule.
          // The premium's offered-classes section and its "See classes" link
          // both disappear in the first case and under-report in the second.
          //
          // The remote row is already in hand for judge assignments and embeds
          // the classes, so fill the gaps from it — per trial, since partial
          // coverage is the normal shape of a per-trial sync.
          const remoteTrials = (remote.data as Record<string, unknown> | null)?.trials;
          data.trials = fillMissingTrialClasses(data.trials, remoteTrials);
        } catch {
          // Offline/failed network: keep the replicated detail row.
        }

        return { data, error: null };
      },
      () => postgrestGetShowById(id),
      'show',
      'select_by_id_complete'
    );
  } catch (error) {
    return { data: null, error: error as DatabaseError };
  }
};

// Get upcoming shows (excluding soft-deleted)
export const getUpcomingShows = async (limit = 10) => {
  try {
    return await withReplicationFallback(
      async () => {
        const [shows, clubsMap, trialsMap] = await Promise.all([
          replicatedShowsTable.getUpcomingShows(),
          loadClubsMap(),
          loadTrialsByShowMap(),
        ]);
        const limited = shows.slice(0, limit);
        const data = mapShowsWithJoins(
          limited,
          clubsMap,
          trialsMap,
          EMPTY_CLASSES_MAP,
          EMPTY_JUDGE_MAP
        );
        return { data, error: null };
      },
      () => postgrestGetUpcomingShows(limit),
      'show',
      'select_upcoming'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Get shows by date range (excluding soft-deleted)
export const getShowsByDateRange = async (startDate: string, endDate: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        const [allShows, clubsMap, trialsMap] = await Promise.all([
          loadAllShows(),
          loadClubsMap(),
          loadTrialsByShowMap(),
        ]);
        const filtered = allShows.filter(
          show => show.startDate >= startDate && show.endDate <= endDate
        );
        const data = mapShowsWithJoins(
          filtered,
          clubsMap,
          trialsMap,
          EMPTY_CLASSES_MAP,
          EMPTY_JUDGE_MAP
        );
        return { data, error: null };
      },
      () => postgrestGetShowsByDateRange(startDate, endDate),
      'show',
      'select_by_date_range'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Get shows by club (excluding soft-deleted)
export const getShowsByClub = async (clubId: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        const [shows, clubsMap, trialsMap] = await Promise.all([
          replicatedShowsTable.getShowsByClub(clubId),
          loadClubsMap(),
          loadTrialsByShowMap(),
        ]);
        // Sort descending by start_date (matching original PostgREST behavior)
        shows.sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime());
        const data = mapShowsWithJoins(
          shows,
          clubsMap,
          trialsMap,
          EMPTY_CLASSES_MAP,
          EMPTY_JUDGE_MAP
        );
        return { data, error: null };
      },
      () => postgrestGetShowsByClub(clubId),
      'show',
      'select_by_club'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Search shows by name or location (excluding soft-deleted)
export const searchShows = async (searchTerm: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        const allShows = await loadAllShows();
        const term = searchTerm.toLowerCase();
        const filtered = allShows.filter(
          show =>
            show.name.toLowerCase().includes(term) ||
            (show.location && show.location.toLowerCase().includes(term))
        );
        // Return bare rows (no joins) matching original searchShows select('*')
        const data = filtered.map(show => mapReplicatedShowToDbRow(show));
        return { data, error: null };
      },
      () => postgrestSearchShows(searchTerm),
      'show',
      'search'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Get show statistics (excluding soft-deleted)
export const getShowStatistics = async () => {
  try {
    return await withReplicationFallback(
      async () => {
        const allShows = await loadAllShows();
        return { data: { total: allShows.length }, error: null };
      },
      postgrestGetShowStatistics,
      'show',
      'statistics'
    );
  } catch (error) {
    return { data: null, error: error as DatabaseError };
  }
};

// Get shows by status (excluding soft-deleted)
export const getShowsByStatus = async (status: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        const allShows = await loadAllShows();
        const filtered = allShows.filter(show => show.status === status);
        // Return bare rows (no joins) matching original getShowsByStatus select('*')
        const data = filtered.map(show => mapReplicatedShowToDbRow(show));
        return { data, error: null };
      },
      () => postgrestGetShowsByStatus(status),
      'show',
      'select_by_status'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};

// Get shows where user is a secretary (excluding soft-deleted)
export const getSecretaryShows = async (_userId: string) => {
  try {
    return await withReplicationFallback(
      async () => {
        // Trials only enrich the pull suggestion; a device that can read its saved shows but not
        // the trials table must still list them (offline-first), so the zone just stays unknown.
        const [allShows, trialsMap] = await Promise.all([
          loadAllShows(),
          loadTrialsByShowMap().catch(() => new Map<string, ReplicatedTrial[]>()),
        ]);
        if (allShows.length === 0) {
          return await postgrestGetSecretaryShows();
        }

        // Sort descending by start_date (matching original PostgREST behavior)
        const sorted = [...allShows].sort(
          (a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime()
        );
        // Return only the fields the original query selected
        const data = sorted.map(show => ({
          id: show.id,
          name: show.name,
          start_date: show.startDate,
          end_date: show.endDate,
          entry_close_date: show.entryCloseDate ?? null,
          entry_close_time: show.entryCloseTime ?? null,
          // The show's entry-window zone is its first trial's (MYK9-2688).
          trials: (trialsMap.get(show.id) ?? []).map(t => ({
            id: t.id,
            date: t.date ?? null,
            timezone: t.timezone ?? null,
          })),
        }));
        return { data, error: null };
      },
      postgrestGetSecretaryShows,
      'show',
      'select_secretary_shows'
    );
  } catch (error) {
    return { data: [], error: error as DatabaseError };
  }
};
