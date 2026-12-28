import { ShowJudgeAssignment } from './judge-types';
import type { ShowExperienceSnapshot } from '@/features/experience/experienceSnapshot';
export type { ShowExperienceSnapshot } from '@/features/experience/experienceSnapshot';

// Re-export types from other modules that are commonly used with shows
export type { User } from './user-types';
export type { ShowClass } from './exhibitor-types';
import type { ShowAscaFacts } from '@/services/replication/showAscaFactColumns';

export interface ShowStat {
  title: string;
  iconClass: string;
  iconBg: string;
  iconColor: string;
  value: string;
  trend: string;
  trendIcon: string;
  trendColor: string;
  detail1: string;
  detail2: string;
  progress: string;
  progressColor: string;
}

export interface ShowTrial {
  id: string;
  name: string;
  date: string;
  trialNumber: string;
  status: string;
  /** MYK9-2186: set when the trial is soft-deleted, so a premium can leave it out. */
  deletedAt?: string | null | undefined;
  timezone?: string | null | undefined;
  registryId?: string | null | undefined;
  trialType?: string | undefined;
  classes?: Class[] | undefined;
  /** MYK9-3493: set by the public page when it left out every class of the trial. */
  allClassesCancelled?: boolean | undefined;
  // Entry limits
  maxEntriesPerDog?: number | undefined;
  maxTotalEntries?: number | undefined;
  maxEntriesPerHandler?: number | undefined;
  // The show-creation wizard's real trial creation sequence (MYK9-827) — the
  // same ordinal `computeDayTrialNumber` reads off `trials.display_order` on
  // the warm path. Carried here so a cached show detail can back that same
  // ordinal when the scoped trial read is unavailable.
  displayOrder?: number | null | undefined;
  /** AKC event number, printed on the results catalog from cached trials too (MYK9-3646). */
  eventNumber?: string | undefined;
}

export interface Class {
  id: string;
  templateId?: string | undefined;
  name: string;
  description?: string | undefined;
  entryFee?: number | undefined;
  jumpHeights?: string[] | undefined;
  // Entry limits and restrictions
  maxEntries?: number | undefined;
  allowWaitlist?: boolean | undefined;
  maxDogsPerHandler?: number | undefined;
  // Class restrictions
  level?: string | undefined;
  element?: string | undefined;
  section?: string | undefined;
  competitionType?: string | undefined;
  breedRestrictions?: string[] | undefined;
  ageRestrictions?: { min?: number | undefined; max?: number | undefined } | undefined;
  heightRestrictions?: { min?: number | undefined; max?: number | undefined } | undefined;
  handlerAgeRestrictions?: { min?: number | undefined; max?: number | undefined } | undefined;
  // Schedule info
  startTime?: string | undefined;
  estimatedDuration?: number | undefined; // in minutes
  // Scent work specific rule fields (legacy/compatibility; not yet DB-persisted)
  hidesUsed?: string | undefined;
  distractionsUsed?: string | undefined;
  itemsUsed?: string | undefined;
  timeLimit1?: string | undefined;
  timeLimit2?: string | undefined;
  timeLimit3?: string | undefined;
}

export interface Show extends ShowAscaFacts {
  id: string;
  name: string;
  organization: string;
  startDate: string;
  endDate: string;
  location: string;
  /** MYK9-2245: the venue's separate columns, which the premium composes its venue from. */
  venueName?: string | undefined;
  address?: string | undefined;
  city?: string | undefined;
  state?: string | undefined;
  zipCode?: string | undefined;
  // Venue coordinates, secretary-confirmed via VenuePinMap; null = no pin placed
  latitude?: number | null;
  longitude?: number | null;
  status: string;
  events: string[];
  source: 'myK9Show' | 'external';
  // Published premium PDF — set by the Publish-for-Exhibitors flow.
  // New publications use the immutable Storage path; the URL is a legacy
  // compatibility field and is cleared by the canonical commit.
  publishedPremiumPath?: string | null;
  publishedPremiumUrl?: string | null;
  publishedPremiumAt?: string | null;
  publishedPremiumVersion?: number | null;
  /** MYK9-2054: the club's own premium as a link (publishes_own_premium); RPC-owned. */
  ownPremiumLink?: string | null;
  updatedAt?: string | null;
  // Entry information
  entryOpenDate: string;
  entryCloseDate: string;
  /** shows.entry_open_time (default 00:00): `HH:MM:SS` as read, `HH:MM` as written (MYK9-2679). */
  entryOpenTime?: string | undefined;
  /** `HH:MM:SS`; shows.entry_close_time (default 23:59). */
  entryCloseTime?: string | undefined;
  preEntryFee: string;
  dayOfShowFee?: string | undefined; // Fee for registrations made on day of show
  juniorHandlerFee?: string | undefined;
  entryDeadline?: string | undefined; // Entry deadline date
  lateEntryDeadline?: string | undefined; // Late entry deadline date
  // Club relationship - FIXED: Added proper foreign key
  clubId: string; // Proper foreign key to Club
  /** MYK9-3675: a practice club's show (`clubs.is_demo`): labelled, and kept out of search. */
  isPractice?: boolean | undefined;
  // Club info (denormalized for performance, but club should be source of truth)
  clubName: string;
  clubAddress: string;
  clubEmail: string;
  logoUrl: string;
  coverImageUrl: string;
  accentColor: string;
  // Judge assignments
  assignedJudges: ShowJudgeAssignment[];
  // Show statistics
  stats: ShowStat[];
  // Associated trials. Present ONLY when a DB-joined read embedded them
  // (`mapDatabaseToShow`); absent on every show from `useShowStore` (see
  // `StoreShow`). Absent means "not loaded on this object", never "this show
  // has no trials": resolve trials from `useTrialStore`, and the entry-window
  // zone from `useEntryWindowTimezone` (MYK9-676).
  trials?: ShowTrial[] | undefined;
  /**
   * The entry-window zone (the first trial's), resolved from the trial store
   * for a show that carries no `trials` (MYK9-714). Absent means "not
   * resolved on this object"; `getEntryStatus` then reads `trials`, and only
   * with neither falls back to America/New_York.
   */
  entryWindowTimeZone?: string | undefined;
  // Entry limits
  maxEntriesPerDog?: number | undefined;
  maxTotalEntries?: number | undefined;
  allowNonOwnerHandlers?: boolean | undefined;
  isNationals?: boolean | undefined;
  // Optional message included in registration confirmation emails
  confirmationMessage?: string | undefined;
  // Starting armband number for auto-assignment (default 100)
  startingArmbandNumber?: number | undefined;
  // Payment method configuration
  acceptCheckPayments?: boolean | undefined;
  acceptCashPayments?: boolean | undefined;
  onlineEntriesEnabled?: boolean | undefined;
  /** MYK9-1685 "This show uses…" switches (shows.uses_* / publishes_own_premium). */
  usesDeviceScoring?: boolean | undefined;
  usesPaperPacket?: boolean | undefined;
  usesVolunteers?: boolean | undefined;
  publishesOwnPremium?: boolean | undefined;
  /**
   * `shows.allow_waitlist`: "Allow wait lists" for the whole show. A class with no setting of
   * its own follows it (MYK9-1019). Written only by the Waitlist tab's settings card.
   */
  allowsWaitlist?: boolean | undefined;
  /** `shows.accepts_day_of_entries` (MYK9-3065): the club takes day-of-trial entries. Off is pre-entry only. */
  acceptsDayOfEntries?: boolean | undefined;
  /**
   * `shows.early_discount_ends_on` (MYK9-3085 / MYK9-3098): the last day of the early-entry
   * discount. From the next day a new entry pays the day-of price. Null = no discount date.
   */
  earlyDiscountEndsOn?: string | null | undefined;
  /** shows.version as last read from the server (MYK9-979). */
  serverVersion?: number | undefined;

  // Heritage / registry columns (migration 192)
  landing_style?: string | null;
  // Experience style — single source of truth for all 4 touchpoints (migration 195)
  style?: string | null;
  experienceIsPublished?: boolean;
  experiencePublishedAt?: string | null;
  experiencePublishedStyle?: string | null;
  experiencePublishedContent?: ShowExperienceSnapshot | null;

  // Banner per-club brand color (migration 20260515212527). Hex; default is
  // deep teal `#0d4d4f` enforced by DB default. Other styles ignore this.
  brand_color?: string | null;

  // Sync metadata for Local-First architecture
  _version?: number | undefined;
  _lastModified?: Date | undefined;
  _lastModifiedBy?: string | undefined;
  _syncStatus?: 'synced' | 'pending' | 'error' | 'conflict' | undefined;
  _localOnly?: boolean | undefined;
}

// Export Trial interface (previously ShowTrial)
export type Trial = ShowTrial;

// Input types for creating/updating shows
export interface ShowInput extends ShowAscaFacts {
  name: string;
  organization: string;
  startDate: string;
  endDate: string;
  location: string;
  latitude?: number | null;
  longitude?: number | null;
  status: string;
  events: string[];
  source: 'myK9Show' | 'external';
  entryOpenDate: string;
  entryCloseDate: string;
  /** `HH:MM` (MYK9-2679); unset leaves the stored time. */
  entryOpenTime?: string | undefined;
  entryCloseTime?: string | undefined;
  preEntryFee: string;
  dayOfShowFee?: string | undefined;
  juniorHandlerFee?: string | undefined;
  clubId: string;
  clubName: string;
  clubAddress: string;
  clubEmail: string;
  logoUrl?: string | undefined;
  coverImageUrl?: string | undefined;
  accentColor?: string | undefined;
  assignedJudges?: ShowJudgeAssignment[] | undefined;
  trials?: ShowTrial[] | undefined;
  // Optional message included in registration confirmation emails
  confirmationMessage?: string | undefined;
  // Starting armband number for auto-assignment (default 100)
  startingArmbandNumber?: number | undefined;
  acceptCheckPayments?: boolean | undefined;
  acceptCashPayments?: boolean | undefined;
  onlineEntriesEnabled?: boolean | undefined;
  /** MYK9-1685 "This show uses…" switches (shows.uses_* / publishes_own_premium). */
  usesDeviceScoring?: boolean | undefined;
  usesPaperPacket?: boolean | undefined;
  usesVolunteers?: boolean | undefined;
  publishesOwnPremium?: boolean | undefined;
  isNationals?: boolean | undefined;
  // Experience style — drives all 4 touchpoints (migration 195)
  style?: string | null;
  experienceIsPublished?: boolean;
  experiencePublishedAt?: string | null;
  experiencePublishedStyle?: string | null;
  experiencePublishedContent?: ShowExperienceSnapshot | null;
  // Index signature for compatibility with Record<string, unknown>
  [key: string]: unknown;
}

/**
 * A show as `useShowStore` holds it: the replicated `shows` row, with NO
 * `trials`. Trials live in `useTrialStore` (replication-backed); resolve them
 * there, or the entry-window zone through `useEntryWindowTimezone`.
 *
 * The store used to carry `trials: []` that nothing ever filled (MYK9-676), so
 * every reader saw "no trials" as fact and the entry-close guard ran in the
 * America/New_York fallback for every show. `Show.trials` is optional for the
 * same reason: a show without it has not been loaded with its trials, which is
 * not the same as a show that has none.
 */
export type StoreShow = Omit<Show, 'trials'>;
