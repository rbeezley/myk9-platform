// Type mapping utilities for Show entity between Zustand and Supabase
import { mapFields } from './mapperUtils';
import type { Show, ShowInput } from '@/types/show-types';
import { readExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import type { DbShow, DbShowInsert, DbShowUpdate } from '@/types/database-mappings';
import { logger } from '@/services/LoggingService';
import type { ReplicatedShow } from '@/services/replication/ReplicatedShowsTable';
import type { ReplicatedClub } from '@/services/replication/ReplicatedClubsTable';
import type { ReplicatedTrial } from '@/services/replication/ReplicatedTrialsTable';
import type { ReplicatedJudgeAssignment } from '@/services/replication/ReplicatedJudgeAssignmentsTable';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { getTrialTimezone } from '@/features/registries';
import { formatTrialTypeLabel } from '@/types/template.types';
import { requireShowClubId } from '@/services/database/shows/requireShowClub';
import { showUsesFromRow } from '@/services/replication/showUsesColumns';
import {
  pickShowAscaFactUpdates,
  showAscaFactColumns,
  showAscaFactsFromRow,
} from '@/services/replication/showAscaFactColumns';

/**
 * Maps ShowInput (from Zustand store) to DbShowInsert (for Supabase insertion)
 */
export const mapShowInputToInsert = (input: ShowInput): DbShowInsert => {
  return {
    name: input.name,
    organization: input.organization,
    start_date: input.startDate,
    end_date: input.endDate,
    location: input.location,
    latitude: input.latitude ?? null,
    longitude: input.longitude ?? null,
    status: input.status,
    entry_open_date: input.entryOpenDate,
    entry_close_date: input.entryCloseDate,
    pre_entry_fee: parseFloat(input.preEntryFee) || null,
    day_of_show_fee: input.dayOfShowFee ? parseFloat(input.dayOfShowFee) : null,
    // Omitted when unset (the column defaults to NULL), so creating a show never names a
    // column an unmigrated database does not have yet.
    ...(input.juniorHandlerFee ? { junior_handler_fee: parseFloat(input.juniorHandlerFee) } : {}),
    // MYK9-1008: shows.club_id is NOT NULL; refuse with a sentence, not a 23502.
    club_id: requireShowClubId(input.clubId),
    max_entries_per_dog: null, // Will be set from trials
    max_total_entries: null, // Will be set from trials
    allow_non_owner_handlers: true, // Default to true
    logo_url: input.logoUrl || null,
    cover_image_url: input.coverImageUrl || null,
    accent_color: input.accentColor || null,
    confirmation_message: input.confirmationMessage || null,
    starting_armband_number: input.startingArmbandNumber ?? 100,

    // Note: events, source, club_name, club_address, club_email do NOT exist in the
    // database schema. These are app-only fields derived from the club relation or
    // computed locally. Sending them to Supabase would cause insert errors.
    // assignedJudges are stored in the separate judge_assignments table, not on shows.
    // TODO: Remove `as DbShowInsert` cast after regenerating Supabase types (run `supabase gen types`)
  } as DbShowInsert;
};

/**
 * Maps ShowInput (from Zustand store) to DbShowUpdate (for Supabase updates)
 */
export const mapShowInputToUpdate = (input: Partial<ShowInput>): DbShowUpdate => {
  const update: Record<string, unknown> = {};

  if (input.name !== undefined) update.name = input.name;
  if (input.organization !== undefined) update.organization = input.organization;
  if (input.startDate !== undefined) update.start_date = input.startDate;
  if (input.endDate !== undefined) update.end_date = input.endDate;
  if (input.location !== undefined) update.location = input.location;
  if (input.latitude !== undefined) update.latitude = input.latitude;
  if (input.longitude !== undefined) update.longitude = input.longitude;
  if (input.status !== undefined) update.status = input.status;
  if (input.entryOpenDate !== undefined) update.entry_open_date = input.entryOpenDate;
  if (input.entryCloseDate !== undefined) update.entry_close_date = input.entryCloseDate;
  if (input.preEntryFee !== undefined) update.pre_entry_fee = parseFloat(input.preEntryFee) || null;
  if (input.dayOfShowFee !== undefined)
    update.day_of_show_fee = input.dayOfShowFee ? parseFloat(input.dayOfShowFee) : null;
  if (input.juniorHandlerFee !== undefined)
    update.junior_handler_fee = input.juniorHandlerFee ? parseFloat(input.juniorHandlerFee) : null;
  if (input.clubId !== undefined) update.club_id = input.clubId;
  if (input.logoUrl !== undefined) update.logo_url = input.logoUrl || null;
  if (input.coverImageUrl !== undefined) update.cover_image_url = input.coverImageUrl || null;
  if (input.accentColor !== undefined) update.accent_color = input.accentColor || null;
  if (input.confirmationMessage !== undefined)
    update.confirmation_message = input.confirmationMessage || null;
  if (input.startingArmbandNumber !== undefined)
    update.starting_armband_number = input.startingArmbandNumber;
  Object.assign(update, showAscaFactColumns(input)); // MYK9-2290
  // Style has an exclusive Preview RPC path. Omitting it here prevents a
  // stale settings-form snapshot from clobbering a newer draft style.

  // Note: events, source, club_name, club_address, club_email do NOT exist in the
  // database schema. These are app-only fields derived from the club relation or
  // computed locally. assignedJudges are stored in the separate judge_assignments table.

  return update as DbShowUpdate;
};

/**
 * Maps DbShow (from Supabase) to Show (for Zustand store)
 */
export const mapDatabaseToShow = (
  dbShow: DbShow & {
    trial?: unknown[];
    trials?: unknown[];
    club?: unknown;
    judge_assignment?: unknown[];
    judge_assignments?: unknown[];
  }
): Show => {
  const resolveJudgePerson = (
    row: Record<string, unknown>
  ): Record<string, unknown> | undefined => {
    const person = row.judge || row.people;
    if (Array.isArray(person)) {
      return person[0] as Record<string, unknown> | undefined;
    }
    return person as Record<string, unknown> | undefined;
  };

  // Map trials from database format (if available)
  // Supabase returns the key matching the table name ("trials", plural) or the alias ("trial", singular)
  const rawTrials = dbShow.trials || dbShow.trial || [];
  const trials = rawTrials.map((trial: unknown) => {
    const trialObj = trial as Record<string, unknown>;
    return {
      id: trialObj.id as string,
      name: (trialObj.name || '') as string,
      date: (trialObj.date || '') as string,
      trialNumber: (trialObj.trial_number || '') as string,
      status: (trialObj.status || 'planned') as string,
      deletedAt: (trialObj.deleted_at ?? trialObj.deletedAt ?? null) as string | null,
      timezone: getTrialTimezone({
        id: trialObj.id as string | null | undefined,
        timezone: trialObj.timezone as string | null | undefined,
      }),
      registryId: (trialObj.registry_id ?? trialObj.registryId ?? null) as string | null,
      // MYK9-827: the same ordinal `computeDayTrialNumber` reads off the warm
      // `trials.display_order` column, carried here so a fallback report built
      // from a cached show detail (useReportData) sorts same-day trials the
      // same way instead of falling back to UUID order.
      displayOrder: (trialObj.display_order ?? trialObj.displayOrder ?? null) as number | null,
      // `undefined` when the read did not embed classes (the guest Browse
      // query leaves them out), `[]` only when it did and found none. Reading
      // "not fetched" as "none" labelled every open show "Classes Not Ready"
      // to a signed-out visitor (MYK9-756).
      classes: (Array.isArray(trialObj.class) ? (trialObj.class as unknown[]) : undefined)?.map(
        (cls: unknown) => {
          const classObj = cls as Record<string, unknown>;
          return {
            id: classObj.id as string,
            templateId:
              ((classObj.template_id || classObj.templateId) as string | undefined) ?? undefined,
            name: classObj.name as string,
            description: (classObj.description || '') as string,
            entryFee: (classObj.entry_fee || 0) as number,
            jumpHeights: (classObj.jump_heights || []) as string[],
            maxEntries: classObj.max_entries as number | undefined,
            // The class's own exception; undefined follows the show (MYK9-1019).
            allowWaitlist: (classObj.allow_waitlist as boolean | null | undefined) ?? undefined,
            maxDogsPerHandler: classObj.max_dogs_per_handler as number | undefined,
            level: classObj.level as string | undefined,
            element: classObj.element as string | undefined,
            section: classObj.section as string | undefined,
            competitionType: classObj.competition_type as string | undefined,
            breedRestrictions: (classObj.breed_restrictions || []) as string[],
            ageRestrictions: classObj.age_restrictions
              ? {
                  min: (classObj.age_restrictions as Record<string, unknown>).min as number,
                  max: (classObj.age_restrictions as Record<string, unknown>).max as number,
                }
              : classObj.age_min !== undefined || classObj.age_max !== undefined
                ? {
                    min: classObj.age_min as number | undefined,
                    max: classObj.age_max as number | undefined,
                  }
                : undefined,
            heightRestrictions: classObj.height_restrictions
              ? {
                  min: (classObj.height_restrictions as Record<string, unknown>).min as number,
                  max: (classObj.height_restrictions as Record<string, unknown>).max as number,
                }
              : classObj.height_min !== undefined || classObj.height_max !== undefined
                ? {
                    min: classObj.height_min as number | undefined,
                    max: classObj.height_max as number | undefined,
                  }
                : undefined,
            handlerAgeRestrictions: classObj.handler_age_restrictions
              ? {
                  min: (classObj.handler_age_restrictions as Record<string, unknown>).min as number,
                  max: (classObj.handler_age_restrictions as Record<string, unknown>).max as number,
                }
              : classObj.handler_age_min !== undefined || classObj.handler_age_max !== undefined
                ? {
                    min: classObj.handler_age_min as number | undefined,
                    max: classObj.handler_age_max as number | undefined,
                  }
                : undefined,
            startTime: classObj.start_time as string | undefined,
            estimatedDuration: classObj.estimated_duration as number | undefined,
          };
        }
      ),
      maxEntriesPerDog: trialObj.max_entries_per_dog as number | undefined,
      maxTotalEntries: trialObj.max_total_entries as number | undefined,
      maxEntriesPerHandler: trialObj.max_entries_per_handler as number | undefined,
    };
  });

  // Map judge assignments from judge_assignments table, grouped by person
  const rawJudgeAssignments = dbShow.judge_assignments || dbShow.judge_assignment || [];
  const judgesByPerson = new Map<string, Record<string, unknown>[]>();
  for (const row of rawJudgeAssignments as Array<Record<string, unknown>>) {
    const personId = (row.person_id as string) || '';
    const group = judgesByPerson.get(personId) || [];
    group.push(row);
    judgesByPerson.set(personId, group);
  }
  const assignedJudges = Array.from(judgesByPerson.entries()).map(([personId, rows]) => {
    const firstRow = rows[0];
    // The show query aliases the people join as "judge"; older call sites and
    // tests may still provide it as "people". Keep both shapes displayable.
    const person = resolveJudgePerson(firstRow);

    return {
      judgeId: personId,
      judgeName: person ? `${person.first_name || ''} ${person.last_name || ''}`.trim() : '',
      assignedDate:
        (firstRow.confirmed_at as string)?.split('T')[0] ||
        (firstRow.created_at as string)?.split('T')[0] ||
        new Date().toISOString().split('T')[0],
      assignedClasses: rows
        .map(r => r.class_id as string | null)
        .filter((id): id is string => id !== null),
      hasShowLevelAssignment: rows.some(r => (r.class_id ?? null) === null),
    };
  });

  return {
    id: dbShow.id,
    name: dbShow.name,
    organization: dbShow.organization,
    startDate: dbShow.start_date,
    endDate: dbShow.end_date,
    location: dbShow.location || '',
    venueName: dbShow.venue_name ?? undefined,
    address: dbShow.address ?? undefined,
    city: dbShow.city ?? undefined,
    state: dbShow.state ?? undefined,
    zipCode: dbShow.zip_code ?? undefined,
    latitude: dbShow.latitude ?? null,
    longitude: dbShow.longitude ?? null,
    status: dbShow.status || 'upcoming',
    // Extract unique trial types (e.g., "Scent Work", "Agility"), falling back
    // to organization. Accept BOTH spellings: a PostgREST row carries
    // `trial_type`, but a row from `replicatedTrialsTable` carries `trialType`,
    // and the browse list is fed by replication. Reading only the snake_case
    // key silently yielded `[organization]` for every show, which made every
    // discipline filter on /shows return zero results.
    // MYK9-807: some rows store the raw trial-type key ('SCENT_WORK') rather
    // than its display label ('Scent Work') — signed-out /shows cards render
    // this array directly, so an unformatted key surfaced verbatim (2026-09-26
    // exhibitor walk, E51). `formatTrialTypeLabel` is idempotent on an
    // already-correct label, so this is a no-op everywhere else.
    events: (() => {
      const trialTypes = [
        ...new Set(
          (rawTrials as Array<Record<string, unknown>>)
            .map(t => (t.trial_type ?? t.trialType) as string | null)
            .filter((s): s is string => !!s)
            .map(formatTrialTypeLabel)
        ),
      ];
      return trialTypes.length > 0 ? trialTypes : [dbShow.organization];
    })(),
    source: ((dbShow as Record<string, unknown>).source as 'myK9Show' | 'external') || 'myK9Show', // Use source from database or default
    entryOpenDate: dbShow.entry_open_date || '',
    entryCloseDate: dbShow.entry_close_date || '',
    // '' not '0': a NULL fee is UNSET, and '0' is truthy, so every landing's
    // `if (show?.preEntryFee)` guard passed and published "First entry $0.00"
    // on a club's shareable page. The guards are already written to skip an
    // empty value.
    preEntryFee: dbShow.pre_entry_fee?.toString() ?? '',
    dayOfShowFee: dbShow.day_of_show_fee?.toString() || undefined,
    juniorHandlerFee: dbShow.junior_handler_fee?.toString() || undefined,
    entryDeadline: (dbShow as Record<string, unknown>).entry_deadline as string | undefined,
    lateEntryDeadline: (dbShow as Record<string, unknown>).late_entry_deadline as
      string | undefined,
    clubId: dbShow.club_id || '',
    clubName:
      ((dbShow as Record<string, unknown>).club_name as string) ||
      ((dbShow.club as Record<string, unknown>)?.name as string) ||
      '', // Direct field or relation
    clubAddress:
      ((dbShow as Record<string, unknown>).club_address as string) ||
      ((dbShow.club as Record<string, unknown>)?.address as string) ||
      '', // Direct field or relation
    clubEmail:
      ((dbShow as Record<string, unknown>).club_email as string) ||
      ((dbShow.club as Record<string, unknown>)?.email as string) ||
      '', // Direct field or relation
    logoUrl:
      dbShow.logo_url || ((dbShow.club as Record<string, unknown>)?.logo_url as string) || '',
    publishedPremiumPath:
      ((dbShow as Record<string, unknown>).published_premium_path as string | null) ?? null,
    publishedPremiumUrl:
      ((dbShow as Record<string, unknown>).published_premium_url as string | null) ?? null,
    publishedPremiumAt:
      ((dbShow as Record<string, unknown>).published_premium_at as string | null) ?? null,
    publishedPremiumVersion:
      ((dbShow as Record<string, unknown>).published_premium_version as number | null) ?? null,
    ownPremiumLink: ((dbShow as Record<string, unknown>).own_premium_link as string | null) ?? null,
    updatedAt: ((dbShow as Record<string, unknown>).updated_at as string | null) ?? null,
    coverImageUrl:
      dbShow.cover_image_url ||
      ((dbShow.club as Record<string, unknown>)?.cover_image_url as string) ||
      '',
    accentColor:
      dbShow.accent_color ||
      ((dbShow.club as Record<string, unknown>)?.accent_color as string) ||
      '',
    assignedJudges: assignedJudges, // Mapped from judge_assignment table
    stats: [], // Initialize empty stats - will be calculated separately
    trials: trials,
    maxEntriesPerDog: dbShow.max_entries_per_dog || undefined,
    maxTotalEntries: dbShow.max_total_entries || undefined,
    allowNonOwnerHandlers: dbShow.allow_non_owner_handlers || true,
    isNationals: dbShow.is_nationals ?? false,
    // MYK9-830: the header's "Payment methods" tile reads these off the Show
    // object; dropping them here silently hid Check/Cash even when the
    // wizard set both flags on the row.
    acceptCheckPayments: dbShow.accept_check_payments ?? undefined,
    acceptCashPayments: dbShow.accept_cash_payments ?? undefined,
    onlineEntriesEnabled: dbShow.online_entries_enabled ?? undefined,
    ...showUsesFromRow(dbShow),
    ...showAscaFactsFromRow(dbShow),
    // TODO: Remove cast after regenerating Supabase types (run `supabase gen types`)
    confirmationMessage:
      ((dbShow as Record<string, unknown>).confirmation_message as string) || undefined,
    startingArmbandNumber:
      ((dbShow as Record<string, unknown>).starting_armband_number as number | undefined) ?? 100,
    style: ((dbShow as Record<string, unknown>).style as string | null) ?? null,
    experienceIsPublished:
      ((dbShow as Record<string, unknown>).experience_is_published as boolean | null) ?? false,
    experiencePublishedAt:
      ((dbShow as Record<string, unknown>).experience_published_at as string | null) ?? null,
    experiencePublishedStyle:
      ((dbShow as Record<string, unknown>).experience_published_style as string | null) ?? null,
    experiencePublishedContent: readExperienceSnapshot(
      (dbShow as Record<string, unknown>).experience_published_content
    ),

    // Sync metadata for Local-First architecture
    _version: 1, // Default version
    _lastModified: new Date(dbShow.updated_at || dbShow.created_at || new Date().toISOString()),
    _lastModifiedBy: 'system', // Default value
    _syncStatus: 'synced',
    _localOnly: false,
  };
};

/**
 * Maps array of DbShow to array of Show
 */
export const mapDatabaseShowsArray = (
  dbShows: (DbShow & {
    trial?: unknown[];
    trials?: unknown[];
    club?: unknown;
    judge_assignment?: unknown[];
    judge_assignments?: unknown[];
  })[]
): Show[] => {
  return dbShows.map(mapDatabaseToShow);
};

/**
 * Maps Show (from Zustand store) back to ShowInput for form editing
 */
export const mapShowToShowInput = (show: Show): ShowInput => {
  return {
    name: show.name,
    organization: show.organization,
    startDate: show.startDate,
    endDate: show.endDate,
    location: show.location,
    latitude: show.latitude ?? null,
    longitude: show.longitude ?? null,
    status: show.status,
    events: show.events,
    source: show.source,
    entryOpenDate: show.entryOpenDate,
    entryCloseDate: show.entryCloseDate,
    preEntryFee: show.preEntryFee,
    dayOfShowFee: show.dayOfShowFee,
    clubId: show.clubId,
    clubName: show.clubName,
    clubAddress: show.clubAddress,
    clubEmail: show.clubEmail,
    assignedJudges: show.assignedJudges,
    trials: show.trials,
    confirmationMessage: show.confirmationMessage,
    startingArmbandNumber: show.startingArmbandNumber,
    ...pickShowAscaFactUpdates(show),
    ...(show.style != null && { style: show.style }),
  };
};

/**
 * Utility function to safely parse JSON fields
 */
export const safeParseJson = <T>(jsonString: string | null | undefined, fallback: T): T => {
  if (!jsonString) return fallback;

  try {
    return JSON.parse(jsonString) as T;
  } catch (error) {
    logger.warn('Failed to parse JSON:', 'mappers', {}, error as Error);
    return fallback;
  }
};

/**
 * Utility function to validate show data before mapping
 */
export const validateShowData = (show: Show | ShowInput): string[] => {
  const errors: string[] = [];

  if (!show.name?.trim()) {
    errors.push('Show name is required');
  }

  if (!show.organization?.trim()) {
    errors.push('Organization is required');
  }

  if (!show.startDate) {
    errors.push('Start date is required');
  }

  if (!show.endDate) {
    errors.push('End date is required');
  }

  if (show.startDate && show.endDate && new Date(show.startDate) > new Date(show.endDate)) {
    errors.push('Start date must be before end date');
  }

  if (!show.location?.trim()) {
    errors.push('Location is required');
  }

  if (!show.clubId?.trim()) {
    errors.push('Club selection is required');
  }

  if (!show.entryOpenDate) {
    errors.push('Entry open date is required');
  }

  if (!show.entryCloseDate) {
    errors.push('Entry close date is required');
  }

  if (
    show.entryOpenDate &&
    show.entryCloseDate &&
    new Date(show.entryOpenDate) > new Date(show.entryCloseDate)
  ) {
    errors.push('Entry open date must be before entry close date');
  }

  return errors;
};

/**
 * Create a default ShowInput for new show creation
 */
export const createDefaultShowInput = (): Partial<ShowInput> => {
  const today = new Date();
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, today.getDate());

  // Build full datetime defaults with sensible times
  const startDate = new Date(nextMonth);
  startDate.setHours(8, 0, 0, 0);

  const endDate = new Date(nextMonth);
  endDate.setHours(17, 0, 0, 0);

  const entryOpenDate = new Date(today);
  entryOpenDate.setHours(0, 0, 0, 0);

  const entryCloseDate = new Date(nextMonth.getTime() - 7 * 24 * 60 * 60 * 1000);
  entryCloseDate.setHours(23, 59, 0, 0);

  return {
    name: '',
    organization: 'AKC',
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
    location: '',
    status: 'upcoming',
    events: ['Agility'],
    source: 'myK9Show',
    entryOpenDate: entryOpenDate.toISOString(),
    entryCloseDate: entryCloseDate.toISOString(),
    preEntryFee: '25.00',
    dayOfShowFee: '30.00',
    clubId: '',
    clubName: '',
    clubAddress: '',
    clubEmail: '',
    assignedJudges: [],
    trials: [],
  };
};

// ---------------------------------------------------------------------------
// Replication mappers — convert camelCase replicated types to snake_case DB
// row shapes so downstream consumers (stores, UI) see the same shape as
// PostgREST responses.
// ---------------------------------------------------------------------------

/**
 * Convert a ReplicatedClub to the snake_case club sub-object shape returned
 * by PostgREST when selecting `club:clubs(id, name, logo_url, ...)`.
 *
 * Two variants: "summary" (used by list queries) and "detail" (used by getShowById).
 */
export const mapReplicatedClubToSummaryRow = (club: ReplicatedClub): Record<string, unknown> =>
  mapFields(club as unknown as Record<string, unknown>, {
    id: 'id',
    name: 'name',
    logo_url: 'logoUrl',
    cover_image_url: 'coverImageUrl',
    accent_color: 'accentColor',
  });

export const mapReplicatedClubToDetailRow = (club: ReplicatedClub): Record<string, unknown> =>
  mapFields(club as unknown as Record<string, unknown>, {
    id: 'id',
    name: 'name',
    address: 'address',
    phone: 'phone',
    email: 'email',
    website: 'website',
    logo_url: 'logoUrl',
    cover_image_url: 'coverImageUrl',
    accent_color: 'accentColor',
  });

/**
 * Convert a ReplicatedTrial to the snake_case trial sub-object shape
 * returned by PostgREST `trials(...)` select.
 */
export const mapReplicatedClassToRow = (classData: ReplicatedClass): Record<string, unknown> =>
  mapFields(classData as unknown as Record<string, unknown>, {
    id: 'id',
    trial_id: 'trialId',
    template_id: 'templateId',
    name: 'name',
    description: 'description',
    entry_fee: 'entryFee',
    jump_heights: 'jumpHeights',
    max_entries: 'maxEntries',
    allow_waitlist: 'allowsWaitlist',
    max_dogs_per_handler: 'maxDogsPerHandler',
    level: 'level',
    element: 'element',
    section: 'section',
    breed_restrictions: 'breedRestrictions',
    age_min: 'ageMin',
    age_max: 'ageMax',
    height_min: 'heightMin',
    height_max: 'heightMax',
    handler_age_min: 'handlerAgeMin',
    handler_age_max: 'handlerAgeMax',
    start_time: 'startTime',
    estimated_duration: 'estimatedDuration',
  });

export const mapReplicatedTrialToRow = (
  trial: ReplicatedTrial,
  classes: ReplicatedClass[] = []
): Record<string, unknown> => ({
  ...mapFields(trial as unknown as Record<string, unknown>, {
    id: 'id',
    name: 'name',
    date: 'date',
    trial_number: 'trialNumber',
    status: 'status',
    timezone: 'timezone',
    registry_id: 'registryId',
    trial_type: 'trialType',
    max_entries_per_dog: 'maxEntriesPerDog',
    max_total_entries: 'maxTotalEntries',
    max_entries_per_handler: 'maxEntriesPerHandler',
    display_order: 'displayOrder',
  }),
  class: classes.map(mapReplicatedClassToRow),
});

/**
 * Convert a ReplicatedJudgeAssignment to the snake_case row shape
 * returned by PostgREST `judge_assignments(...)` select.
 * The nested `judge` key is NOT populated here — it requires a separate
 * people lookup which is not yet replicated. Pass `null` for now.
 */
export const mapReplicatedJudgeAssignmentToRow = (
  assignment: ReplicatedJudgeAssignment
): Record<string, unknown> => ({
  ...mapFields(assignment as unknown as Record<string, unknown>, {
    id: 'id',
    person_id: 'personId',
    show_id: 'showId',
    trial_id: 'trialId',
    class_id: 'classId',
    status: 'status',
    invited_at: 'invitedAt',
    confirmed_at: 'confirmedAt',
    // MYK9-146: replication rows are public/show-discovery data. Fees and
    // internal assignment notes require the manager RPC and never belong in a
    // replicated show payload, including when an older cache still has them.
  }),
  judge: null, // people table not replicated yet
});

/**
 * Convert a ReplicatedShow to the snake_case DB row shape that consumers
 * expect from PostgREST `select('*')`.
 *
 * Optionally attach joined `club`, `trials`, and `judge_assignments` when
 * the corresponding replicated data is provided.
 */
export const mapReplicatedShowToDbRow = (
  show: ReplicatedShow,
  options?: {
    club?: ReplicatedClub | null;
    trials?: ReplicatedTrial[];
    classesByTrial?: Map<string, ReplicatedClass[]>;
    judgeAssignments?: ReplicatedJudgeAssignment[];
    clubDetail?: boolean;
  }
): Record<string, unknown> => {
  const row: Record<string, unknown> = {
    ...mapFields(show as unknown as Record<string, unknown>, {
      id: 'id',
      name: 'name',
      organization: 'organization',
      start_date: 'startDate',
      end_date: 'endDate',
      location: 'location',
      venue_name: 'venueName',
      address: 'address',
      city: 'city',
      state: 'state',
      zip_code: 'zipCode',
      status: 'status',
      entry_open_date: 'entryOpenDate',
      entry_close_date: 'entryCloseDate',
      pre_entry_fee: 'preEntryFee',
      day_of_show_fee: 'dayOfShowFee',
      junior_handler_fee: 'juniorHandlerFee',
      club_id: 'clubId',
      max_entries_per_dog: 'maxEntriesPerDog',
      max_total_entries: 'maxTotalEntries',
      allow_non_owner_handlers: 'allowsNonOwnerHandlers',
      is_nationals: 'isNationals',
      accept_check_payments: 'acceptCheckPayments',
      accept_cash_payments: 'acceptCashPayments',
      online_entries_enabled: 'onlineEntriesEnabled',
      uses_device_scoring: 'usesDeviceScoring',
      uses_paper_packet: 'usesPaperPacket',
      uses_volunteers: 'usesVolunteers',
      publishes_own_premium: 'publishesOwnPremium',
      asca_sanction_status: 'ascaSanctionStatus',
      scents_by_level: 'scentsByLevel',
      spectators_policy: 'spectatorsPolicy',
      photographer_contact: 'photographerContact',
      logo_url: 'logoUrl',
      cover_image_url: 'coverImageUrl',
      accent_color: 'accentColor',
      // MYK9-2114: the Edit show form reads the note from this row; without it the form reopens empty.
      confirmation_message: 'confirmationMessage',
      style: 'style',
      experience_is_published: 'experienceIsPublished',
      experience_published_at: 'experiencePublishedAt',
      experience_published_style: 'experiencePublishedStyle',
      experience_published_content: 'experiencePublishedContent',
    }),
    deleted_at: null,
  };

  // Attach club sub-object when provided
  if (options?.club) {
    row.club = options.clubDetail
      ? mapReplicatedClubToDetailRow(options.club)
      : mapReplicatedClubToSummaryRow(options.club);
  } else {
    row.club = null;
  }

  // Attach trials array when provided
  if (options?.trials) {
    row.trials = options.trials.map(trial =>
      mapReplicatedTrialToRow(trial, options.classesByTrial?.get(trial.id) ?? [])
    );
  }

  // Attach judge_assignments array when provided
  if (options?.judgeAssignments) {
    row.judge_assignments = options.judgeAssignments.map(mapReplicatedJudgeAssignmentToRow);
  }

  return row;
};
