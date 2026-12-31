import { refetchOnReconnectPolicy } from './reconnectRefetch';
import { QueryCache, MutationCache } from '@tanstack/react-query';
import { logger } from '@/services/LoggingService';
import { captureMonitoredQueryFailure } from '@/services/observability/sentry';
// Side-effect import: installs the missing-viewer-scope check on every
// QueryCache before this module builds one (MYK9-429).
import './viewerScopeGuard';
import { EntityScopedQueryClient, keepPreviousDataInEntityScope } from './entityScopedPlaceholder';
import { isReadDeadlineTimeout } from '@/services/database/readDeadlineFetch';

/**
 * How a query retries a read the Supabase deadline aborted (MYK9-1374). The
 * statement is still running server-side (PostgREST does not cancel it), so
 * the retry is one attempt after a pause long enough for the first copy to
 * finish or time out, jittered so a page's queries do not retry in step.
 */
export const READ_DEADLINE_RETRIES = 1;
export const READ_DEADLINE_RETRY_BASE_MS = 10_000;
export const READ_DEADLINE_RETRY_JITTER_MS = 5_000;
export const readDeadlineRetryDelayMs = (): number =>
  READ_DEADLINE_RETRY_BASE_MS + Math.floor(Math.random() * READ_DEADLINE_RETRY_JITTER_MS);

/**
 * How a query retries a server, gateway or transport failure (MYK9-3016). Every device
 * fails together when the API is struggling, so the old two retries at 0.5 s and 1 s sent
 * three requests inside 1.5 s from each device at the moment the server could least take
 * them. One retry, 3 to 6 s later and jittered per device, lets a brief blip recover on
 * its own while the page keeps showing what it has. The fetch layer separately retries 503
 * and 520 inside a read (readDeadlineFetch); this governs the query layer above it.
 */
export const SERVER_ERROR_RETRIES = 1;
export const SERVER_ERROR_RETRY_BASE_MS = 3_000;
export const SERVER_ERROR_RETRY_JITTER_MS = 3_000;
export const serverErrorRetryDelayMs = (): number =>
  SERVER_ERROR_RETRY_BASE_MS + Math.floor(Math.random() * SERVER_ERROR_RETRY_JITTER_MS);

// Create custom query cache with enhanced deduplication
const createAppQueryCache = () =>
  new QueryCache({
    onError: (error, query) => {
      logger.error('Query error', 'query', { queryKey: query.queryKey }, error as Error);
      // `logger` does not reach Sentry, so a query that fails silently into
      // `isError` leaves no trace anywhere an operator can see (MYK9-231).
      // Opt-in per query, because on an offline-first app most query failures
      // are ordinary connectivity and reporting them all would bury the rest.
      if (query.meta?.reportToSentry) captureMonitoredQueryFailure(error, query.queryKey);
    },
    onSuccess: (data, query) => {
      // Log successful queries for debugging in development
      if (process.env.NODE_ENV === 'development') {
        logger.debug('Query success', 'query', {
          queryKey: query.queryKey,
          dataSize: JSON.stringify(data).length,
        });
      }
    },
  });

// Create custom mutation cache
const createAppMutationCache = () =>
  new MutationCache({
    onError: (error, variables, _context, mutation) => {
      // A mutation that carries private text (e.g. entry form notes) opts out of having its
      // variables written to the persisted/forwarded log.
      const logged = mutation.meta?.sensitiveVariables === true ? '[redacted]' : variables;
      logger.error('Mutation error', 'query', { variables: logged }, error as Error);
    },
    onSuccess: (_data, _variables, _context, mutation) => {
      if (process.env.NODE_ENV === 'development') {
        logger.debug('Mutation success', 'query', { mutationKey: mutation.options.mutationKey });
      }
    },
  });

/**
 * The app's QueryClient, built fresh. The singleton below is the app's one
 * instance; tests that need the PRODUCTION defaults (the placeholder rule in
 * particular) build their own from here rather than copying
 * `getDefaultOptions()` onto a plain `QueryClient`.
 */
export const createAppQueryClient = () =>
  new EntityScopedQueryClient({
    queryCache: createAppQueryCache(),
    mutationCache: createAppMutationCache(),
    defaultOptions: {
      queries: {
        // Enhanced stale time based on data type with performance optimization
        staleTime: 5 * 60 * 1000, // 5 minutes default
        // Enhanced cache time for better memory management
        gcTime: 10 * 60 * 1000, // 10 minutes default
        // Smart retry strategy: never 4xx; one jittered retry for server errors
        retry: (failureCount, error: unknown) => {
          // Don't retry for client errors (4xx)
          if (error && typeof error === 'object' && 'status' in error) {
            const statusError = error as { status: number };
            if (statusError.status >= 400 && statusError.status < 500) {
              return false;
            }
          }
          // A read the 30 s deadline cut off is still running on the server
          // (MYK9-1374): one more try, later, not two more at once.
          if (isReadDeadlineTimeout(error)) return failureCount < READ_DEADLINE_RETRIES;
          // Server, gateway and transport failures: one slow, jittered retry (MYK9-3016).
          return failureCount < SERVER_ERROR_RETRIES;
        },
        retryDelay: (_attemptIndex, error: unknown) =>
          isReadDeadlineTimeout(error) ? readDeadlineRetryDelayMs() : serverErrorRetryDelayMs(),

        // Optimized refetch settings for mobile performance
        refetchOnWindowFocus: false,
        // MYK9-3340: stale data, plus anything answered around the outage. Not 'always', which
        // re-read every mounted query on every device the instant a venue's Wi-Fi returned.
        refetchOnReconnect: refetchOnReconnectPolicy,
        refetchOnMount: true, // Reduced frequency for performance

        // Enhanced request deduplication for mobile
        networkMode: 'online',

        // Keep the previous data while a query re-keys, but only within the
        // same entities: a new search term keeps the list up, a new show,
        // class or dog id does not (MYK9-709). The client swaps this marker
        // for the key-aware rule; see entityScopedPlaceholder.ts.
        placeholderData: keepPreviousDataInEntityScope,

        // Performance optimizations for mobile
        refetchInterval: false, // Disable auto-refetch to save battery/data
        refetchIntervalInBackground: false,

        // Enhanced query function timeout for mobile networks
        meta: {
          timeout: 15000, // 15 seconds timeout for 3G networks
        },
      },
      mutations: {
        // Enhanced retry strategy for mutations
        retry: (failureCount, error: unknown) => {
          // Don't retry for client errors
          if (error && typeof error === 'object' && 'status' in error) {
            const statusError = error as { status: number };
            if (statusError.status >= 400 && statusError.status < 500) {
              return false;
            }
          }
          // Only retry once for mutations to avoid duplicate operations
          return failureCount < 1;
        },
        retryDelay: 1000, // 1 second delay before retry
        networkMode: 'online',
      },
    },
  });

export const queryClient = createAppQueryClient();

// Query key factory for consistent key management
export const queryKeys = {
  // Account notifications (durable public.notifications rows, MYK9-859)
  accountNotifications: (authUserId: string | null) =>
    ['account-notifications', authUserId] as const,

  // Dogs
  dogs: ['dogs'] as const,
  dog: (id: string) => ['dogs', id] as const,
  dogRegistrations: (dogId: string) => ['dogs', dogId, 'registrations'] as const,
  dogHealthRecords: (dogId: string) => ['dogs', dogId, 'health'] as const,
  dogPedigree: (dogId: string) => ['dogs', dogId, 'pedigree'] as const,
  dogCanEdit: (dogId: string) => ['dogs', dogId, 'can-edit'] as const,
  dogCanChangeOwner: (dogId: string) => ['dogs', dogId, 'can-change-owner'] as const,

  // Users
  users: {
    all: ['users'] as const,
    lists: () => ['users', 'list'] as const,
    list: (filters?: Record<string, unknown>) => ['users', 'list', filters] as const,
    details: () => ['users', 'detail'] as const,
    detail: (id: string) => ['users', 'detail', id] as const,
    byRole: (role: string) => ['users', 'role', role] as const,
    search: (searchTerm: string) => ['users', 'search', searchTerm] as const,
    withDogCounts: () => ['users', 'dogCounts'] as const,
    statistics: () => ['users', 'statistics'] as const,
    dogs: (userId: string) => ['users', userId, 'dogs'] as const,
    canEdit: (userId: string) => ['users', userId, 'can-edit'] as const,
    signInStatus: (personId: string) => ['users', personId, 'sign-in-status'] as const,
    mergePreview: (keptId: string, mergedId: string) =>
      ['users', keptId, 'merge-preview', mergedId] as const,
    mergeSwitch: () => ['users', 'merge-switch'] as const,
    liveMerge: (mergedPersonId: string) => ['users', mergedPersonId, 'live-merge'] as const,
    undoReport: (personId: string) => ['users', personId, 'undo-report'] as const,
  },

  // Legacy aliases — still in use by useUsersDatabase / useDogsDatabase.
  // Migration to queryKeys.users.* is incomplete; do not remove without
  // updating callers first.
  people: ['users'] as const,
  person: (id: string) => ['users', 'detail', id] as const,
  personDogs: (userId: string) => ['users', userId, 'dogs'] as const,
  peopleSearch: (searchTerm: string) => ['users', 'search', searchTerm] as const,

  // Shows
  shows: ['shows'] as const,
  show: (id: string) => ['shows', id] as const,
  showTrials: (showId: string) => ['shows', showId, 'trials'] as const,
  showClasses: (showId: string) => ['shows', showId, 'classes'] as const,
  /** MYK9-3064: the club waivers a show requires (current versions). */
  showWaivers: (showId: string) => ['shows', showId, 'waivers'] as const,
  showEntries: (showId: string) => ['shows', showId, 'entries'] as const,
  /** MYK9-3860: the server preview under `showEntries`, shown until the device read answers. */
  showEntriesFirstOpen: (showId: string) => ['shows', showId, 'entries', 'first-open'] as const,
  showRefundsWaiting: (showId: string) => ['shows', showId, 'refunds-waiting'] as const,
  /** Under `show(id)`, so every waitlist mutation's show invalidation refreshes it (MYK9-717). */
  /** MYK9-1948: the Show activity timeline (show_activity_timeline). */
  showActivityTimeline: (showId: string) => ['shows', showId, 'activity-timeline'] as const,
  showWaitlistReport: (showId: string) => ['shows', showId, 'waitlist-report'] as const,
  /** MYK9-2710: the Financial Report's per-form money (financial_report_forms). */
  showFinancialReportForms: (showId: string) =>
    ['shows', showId, 'financial-report-forms'] as const,
  /**
   * The server's class change fee quote for one entry (MYK9-2571). Under `show(id)`,
   * so a show's fee change invalidation refreshes it.
   */
  classChangeFeeQuote: (showId: string, entryId: string, classIds: readonly string[]) =>
    ['shows', showId, 'class-change-fee-quote', entryId, ...classIds] as const,
  /**
   * The secretary list's one batch quote for every waiting request (MYK9-2571).
   * Its own key, never shared with `classChangeFeeQuote`'s shape; under `show(id)`.
   */
  classChangeFeeQuotesBatch: (showId: string, pairsKey: string) =>
    ['shows', showId, 'class-change-fee-quotes-batch', pairsKey] as const,
  upcomingShows: ['shows', 'upcoming'] as const,

  // Class Requirements
  classRequirements: (org: string, element: string, level: string) =>
    ['classRequirements', org, element, level] as const,

  // Clubs
  clubs: ['clubs'] as const,
  club: (id: string) => ['clubs', id] as const,
  clubShows: (clubId: string) => ['clubs', clubId, 'shows'] as const,
  clubOfficials: (clubId: string | undefined) => ['clubs', clubId, 'officials'] as const,
  clubRegistryNumbers: (clubId: string | undefined) =>
    ['clubs', clubId, 'registry-numbers'] as const,

  // Registrations
  registrations: ['registrations'] as const,
  registration: (id: string) => ['registrations', id] as const,
  /** Prefix of every `registrationsByDog` key: every dog's registrations. */
  registrationsByDogAll: ['registrations', 'dog'] as const,
  registrationsByDog: (dogId: string) => ['registrations', 'dog', dogId] as const,
  registrationsByOwner: (ownerId: string) => ['registrations', 'owner', ownerId] as const,

  // Judges
  judgesWithQualifications: ['judges', 'with-qualifications'] as const,

  // Trials
  trial: (id: string) => ['trials', id] as const,
  trialEntries: (trialId: string) => ['trials', trialId, 'entries'] as const,

  // Pipeline
  trialChecklist: (trialId: string) => ['trials', trialId, 'checklist'] as const,
  trialActivityLog: (trialId: string) => ['trials', trialId, 'activity-log'] as const,

  // Sport Templates (DB-driven)
  sportTemplates: ['sport-templates'] as const,
  sportTemplate: (code: string) => ['sport-templates', code] as const,
  sportTemplateRules: (templateId: string) => ['sport-templates', templateId, 'rules'] as const,
  sportTemplateTitles: (templateId: string) => ['sport-templates', templateId, 'titles'] as const,

  // Entries
  entries: ['entries'] as const,
  entry: (id: string) => ['entries', id] as const,
  entriesByStatus: (status: string) => ['entries', 'status', status] as const,
  entriesSearch: (searchTerm: string) => ['entries', 'search', searchTerm] as const,

  // Judges
  judges: {
    rosterSummary: () => ['judges', 'roster-summary'] as const,
    utilization: (filters?: Record<string, unknown>) => ['judges', 'utilization', filters] as const,
    alerts: (days: number) => ['judges', 'alerts', days] as const,
    trends: (year?: number) => ['judges', 'trends', year] as const,
    myStats: (personId: string, year?: number) => ['judges', 'my-stats', personId, year] as const,
    upcoming: (personId: string) => ['judges', 'upcoming', personId] as const,
    assignments: (personId: string) => ['judges', 'assignments', personId] as const,
    qualificationSummary: (personId: string) =>
      ['judges', 'qualification-summary', personId] as const,
  },

  // Show Day (exhibitor live dashboard)
  showDayCheck: (userId: string) => ['show-day', 'check', userId] as const,
  showDayDetails: (userId: string) => ['show-day', 'details', userId] as const,
  showDayRingProgress: (userId: string, classIds: string[]) =>
    ['show-day', 'ring-progress', userId, classIds] as const,

  // Exhibitor Analytics
  myLifetimeStats: () => ['analytics', 'lifetime'] as const,

  // Public Show & Judge Analytics
  showStats: (showId: string) => ['analytics', 'show-stats', showId] as const,
  showClassProgress: (showId: string) => ['analytics', 'show-class-progress', showId] as const,
  showJudges: (showId: string) => ['analytics', 'show-judges', showId] as const,
  judgeShowStats: (judgeId: string, showId: string) =>
    ['analytics', 'judge-show-stats', judgeId, showId] as const,

  // AKC submission data (Results, Submit to AKC)
  akcSubmissionData: (showId: string) => ['akc-submission-data', showId] as const,

  // Check-In Report
  checkInReport: (showId: string) => ['check-in-report', showId] as const,

  // Show Officials
  showOfficials: (showId: string) => ['shows', showId, 'officials'] as const,
  /**
   * MYK9-3513: the trial reports' officials reads, which every officials write must invalidate.
   * Not under 'shows': each background sync invalidates that prefix, and would re-read these.
   */
  showOfficialsReports: (showId: string) => ['show-officials-reports', showId] as const,

  // Volunteers
  volunteers: (showId: string) => ['volunteers', showId] as const,
  volunteerClassAssignments: (showId: string) =>
    ['volunteer-assignments', 'class', showId] as const,
  volunteerGeneralAssignments: (showId: string) =>
    ['volunteer-assignments', 'general', showId] as const,

  // Lunch orders (MYK9-1694). The volunteer keys EXTEND the volunteer-assignment keys, so the
  // existing assignment mutations' invalidations (prefix match) refresh the lunch roster too.
  lunchOrders: (trialId: string) => ['trial-lunch-orders', trialId] as const,
  lunchVolunteersGeneral: (showId: string, trialIds: readonly string[]) =>
    ['volunteer-assignments', 'general', showId, 'lunch-days', [...trialIds].sort()] as const,
  lunchVolunteersByClass: (showId: string) =>
    ['volunteer-assignments', 'class', showId, 'lunch-days'] as const,

  // Legacy aliases for backward compatibility with existing showEntries key
  classEntries: (classId: string) => ['entries', 'class', classId] as const,
  dogEntries: (dogId: string) => ['entries', 'dog', dogId] as const,
  showStatistics: (showId: string) => ['shows', showId, 'statistics'] as const,

  // TV Display
  tvClasses: (showId: string) => ['tv', 'classes', showId] as const,
  tvResults: (showId: string) => ['tv', 'results', showId] as const,

  // Reports
  reportData: (showId: string, trialId: string, classId: string) =>
    ['reports', showId, trialId, classId] as const,
  /** The printed sheets' rows (MYK9-2103): Reports' own show read, cached for the class card. */
  printedSheetEntries: (showId: string) => ['printed-sheet', showId, 'entries'] as const,
  /** MYK9-3266: the people and dog reads hydrated onto those rows, held apart from the rows. */
  printedSheetHydration: (showId: string) => ['printed-sheet', showId, 'hydration'] as const,

  // Organization Agreements
  organizationAgreement: (org: string) => ['organization-agreements', org] as const,
} as const;

// Enhanced cache strategies for different data types
export const cacheStrategies = {
  // Static/rarely changing data (30 minutes stale, 1 hour cache)
  static: {
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  },

  // Moderately dynamic data (5 minutes stale, 10 minutes cache)
  moderate: {
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  },

  // Highly dynamic data (1 minute stale, 2 minutes cache)
  dynamic: {
    staleTime: 1 * 60 * 1000,
    gcTime: 2 * 60 * 1000,
  },

  // Real-time data (30 seconds stale, 1 minute cache)
  realtime: {
    staleTime: 30 * 1000,
    gcTime: 60 * 1000,
  },
} as const;
