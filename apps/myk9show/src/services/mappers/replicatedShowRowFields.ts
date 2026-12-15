import type { FieldMapping } from './mapperUtils';

/**
 * Column -> ReplicatedShow field for the DB-shaped row `mapReplicatedShowToDbRow` builds (what
 * the Edit show form and the show reads go through). A field the replicated row holds but this
 * map omits reads as its default, so the form reopens wrong (MYK9-2114, MYK9-2565). The guard
 * test `replicatedShowRowFields.test.ts` fails when a `ReplicatedShow` key is neither here nor
 * on its explicit exclusion list.
 *
 * Mapping a field here only makes it readable. The writes are separate: the settings cards own
 * `allow_waitlist`, `allow_class_changes_after_close`, `allow_same_day_move_ups` and `accepts_day_of_entries`, and the Edit
 * show save sends only the fields the user changed (`changedShowSaveData`).
 */
export const REPLICATED_SHOW_ROW_FIELDS = {
  id: 'id',
  name: 'name',
  organization: 'organization',
  start_date: 'startDate',
  end_date: 'endDate',
  location: 'location',
  latitude: 'latitude',
  longitude: 'longitude',
  venue_name: 'venueName',
  address: 'address',
  city: 'city',
  state: 'state',
  zip_code: 'zipCode',
  status: 'status',
  entry_open_date: 'entryOpenDate',
  entry_close_date: 'entryCloseDate',
  entry_open_time: 'entryOpenTime',
  entry_close_time: 'entryCloseTime',
  pre_entry_fee: 'preEntryFee',
  day_of_show_fee: 'dayOfShowFee',
  junior_handler_fee: 'juniorHandlerFee',
  starting_armband_number: 'startingArmbandNumber',
  club_id: 'clubId',
  max_entries_per_dog: 'maxEntriesPerDog',
  max_total_entries: 'maxTotalEntries',
  default_judge_day_capacity: 'defaultJudgeDayCapacity',
  allow_non_owner_handlers: 'allowsNonOwnerHandlers',
  is_nationals: 'isNationals',
  accept_check_payments: 'acceptCheckPayments',
  accept_cash_payments: 'acceptCashPayments',
  online_entries_enabled: 'onlineEntriesEnabled',
  uses_device_scoring: 'usesDeviceScoring',
  uses_paper_packet: 'usesPaperPacket',
  uses_volunteers: 'usesVolunteers',
  publishes_own_premium: 'publishesOwnPremium',
  allow_waitlist: 'allowsWaitlist',
  allow_class_changes_after_close: 'allowsClassChangesAfterClose',
  allow_same_day_move_ups: 'allowsSameDayMoveUps',
  accepts_day_of_entries: 'acceptsDayOfEntries',
  early_discount_ends_on: 'earlyDiscountEndsOn',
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
} as const satisfies FieldMapping;
