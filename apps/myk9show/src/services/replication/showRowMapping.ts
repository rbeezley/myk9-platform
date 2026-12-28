/**
 * The shows row -> ReplicatedShow mapping, split out of ReplicatedShowsTable.ts
 * to keep that file under the 500-line limit (MYK9-979). Re-exported there.
 */
import { readExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import type { Database } from '@/types/supabase';
import type { ReplicatedShow } from './ReplicatedShowsTable';
import { showCloseRecordFromRow } from './showCloseRecordColumns';
import { showAscaFactsFromRow } from './showAscaFactColumns';
import { showUsesFromRow } from './showUsesColumns';

type ShowRow = Database['public']['Tables']['shows']['Row'];

/** MYK9-3675: a show downloads with its club's practice flag, so no screen has to look it up. */
export const SHOW_SELECT = '*, club:clubs(is_demo)';

/** A saved show from before the flag. An unsent edit is skipped: a download never rewrites it. */
export function needsPracticeFlag(saved: { ok: boolean; rows: readonly ReplicatedShow[] }) {
  return (
    saved.ok && saved.rows.some(s => s.isPractice === undefined && s._syncStatus !== 'pending')
  );
}

/**
 * Convert database row to app Show type
 */
export function rowToShow(row: ShowRow): ReplicatedShow {
  const publishedFields = row as Record<string, unknown>;
  const club = publishedFields.club as { is_demo?: boolean } | null | undefined;

  return {
    id: String(row.id),
    name: row.name,
    organization: row.organization,
    startDate: row.start_date,
    endDate: row.end_date,
    location: row.location ?? undefined,
    latitude: row.latitude ?? null,
    longitude: row.longitude ?? null,
    venueName: row.venue_name ?? undefined,
    city: row.city ?? undefined,
    state: row.state ?? undefined,
    address: row.address ?? undefined,
    zipCode: row.zip_code ?? undefined,
    status: row.status ?? undefined,
    deletedAt: row.deleted_at ?? null,
    entryOpenDate: row.entry_open_date ?? undefined,
    entryCloseDate: row.entry_close_date ?? undefined,
    entryOpenTime: row.entry_open_time ?? undefined,
    entryCloseTime: row.entry_close_time ?? undefined,
    preEntryFee: row.pre_entry_fee ?? undefined,
    dayOfShowFee: row.day_of_show_fee ?? undefined,
    juniorHandlerFee: row.junior_handler_fee,
    startingArmbandNumber: row.starting_armband_number ?? 100,
    clubId: row.club_id ?? undefined,
    isPractice: club === undefined ? undefined : club?.is_demo === true,
    maxEntriesPerDog: row.max_entries_per_dog ?? undefined,
    maxTotalEntries: row.max_total_entries ?? undefined,
    defaultJudgeDayCapacity: row.default_judge_day_capacity ?? 125,
    allowsNonOwnerHandlers: row.allow_non_owner_handlers ?? undefined,
    isNationals: row.is_nationals ?? undefined,
    acceptCheckPayments: row.accept_check_payments ?? undefined,
    acceptCashPayments: row.accept_cash_payments ?? undefined,
    onlineEntriesEnabled: row.online_entries_enabled ?? undefined,
    allowsWaitlist: row.allow_waitlist ?? undefined,
    allowsClassChangesAfterClose: row.allow_class_changes_after_close ?? undefined,
    allowsSameDayMoveUps: row.allow_same_day_move_ups ?? undefined,
    acceptsDayOfEntries: row.accepts_day_of_entries ?? undefined,
    earlyDiscountEndsOn: row.early_discount_ends_on ?? null,
    ...showUsesFromRow(row),
    ...showCloseRecordFromRow(row),
    ...showAscaFactsFromRow(row),
    serverVersion: row.version,
    logoUrl: row.logo_url ?? undefined,
    coverImageUrl: row.cover_image_url ?? undefined,
    accentColor: row.accent_color ?? undefined,
    confirmationMessage: row.confirmation_message ?? undefined,
    style: ((row as Record<string, unknown>).style as string | undefined) ?? undefined,
    experienceIsPublished:
      (publishedFields.experience_is_published as boolean | null | undefined) ?? undefined,
    experiencePublishedAt:
      (publishedFields.experience_published_at as string | null | undefined) ?? null,
    experiencePublishedStyle:
      (publishedFields.experience_published_style as string | null | undefined) ?? null,
    experiencePublishedContent: readExperienceSnapshot(
      publishedFields.experience_published_content
    ),
  };
}
