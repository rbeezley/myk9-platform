/**
 * @myk9/core
 *
 * Core utilities, types, and constants for the myK9 Platform.
 */

// Logger
export { logger, log, warn, error, debug, info } from './utils/logger';

// Network utilities
export {
  withTimeout,
  TimeoutError,
  calculateBackoffDelay,
  backoffDelay,
  isRetryableError,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_MAX_RETRIES,
  DEFAULT_BACKOFF_BASE_MS,
  MAX_BACKOFF_MS,
  BACKOFF_JITTER,
  TIMEOUT_PRESETS,
} from './utils/network';

// Entity types
export type {
  BaseEntity,
  SyncableEntity,
  LicenseKeyScoped,
  ShowScoped,
  TrialScoped,
  ClassScoped,
  SoftDeletable,
  Auditable,
  EntityWithTraits,
} from './types/entities';

// Class status constants
export {
  CLASS_STATUS,
  LEGACY_STATUS_MAP,
  normalizeClassStatus,
  type ClassStatusValue,
} from './constants/class-status';

// Class display status helper
export {
  getClassDisplayStatus,
  type ClassDisplayStatus,
  type ClassDisplayStatusInput,
} from './helpers/class-display-status';

// Trial composite status (one composed line per trial)
export {
  deriveTrialCompositeStatus,
  deriveTrialStatusKey,
  type TrialCompositeKind,
  type TrialCompositeStatus,
  type TrialStatusKey,
  type TrialStatusSummary,
} from './helpers/trial-status';

// Time formatting utilities
export {
  formatMilliseconds,
  formatSecondsToMMSS,
  formatSecondsToTime,
  splitSecondsToCentis,
  splitMsToCentis,
  formatSecondsAsMSSCC,
  formatMsAsMSSCC,
  type TimeParts,
  formatTimeForDisplay,
  formatTimeLimitSeconds,
} from './utils/timeFormatting';

// Typed-duration parser (the one parser every time field uses)
export {
  parseDuration,
  formatDuration,
  isUnresolvedDuration,
  isDurationFailure,
  type DurationFailure,
  SEARCH_MAX_DIGITS,
  MAX_TIME_MAX_DIGITS,
  type DurationKind,
  type DurationResult,
  type DurationErrorCode,
  type DurationSuggestion,
} from './utils/parseDuration';

// Clock-time (time of day) parser: the one parser every time-of-day field and sort reads
export {
  parseClockTime,
  parseStoredClockTime,
  compareClockTimes,
  formatClockTime,
  formatClockTime24,
  storeClockTime,
  isUnresolvedClockTime,
  UNRESOLVED_MARK,
  isClockTimeFailure,
  TRIAL_HOURS_START_MINUTES,
  TRIAL_HOURS_END_MINUTES,
  type ClockTimeResult,
  type ClockTimeSuccess,
  type ClockTimeFailure,
  type ClockTimeCandidate,
  type ClockTimeErrorCode,
  type ClockTimeStorage,
} from './utils/parseClockTime';

// Date formatting utilities
export {
  formatDateMMDDYYYY,
  formatDateLocal,
  toYYYYMMDD,
  parseLocalDateString,
  getTodayLocal,
  isValidDateFormat,
  dateDifferenceInDays,
  formatDayAbbreviation,
  formatTime,
  formatTrialDate,
} from './utils/dateFormatting';

// Error handling utilities
export { ensureError, isErrorLike, getErrorMessage } from './utils/errors';

// Redaction utilities
export { redactSecretLikeString, redactSecretLikeValue } from './utils/redaction';

// Type guard utilities
export { isObject, isArray, assert, assertNever } from './utils/typeGuards';

// Search and filter utilities
export {
  ordinalPlace,
  unresolvedTieLabel,
  unresolvedTieRanks,
  type TieCandidate,
} from './utils/unresolvedTie';
export { matchesSearch, matchesAny, createDebouncedSearch } from './utils/search';

// Device detection utilities
export {
  detectDeviceCapabilities,
  getDeviceTier,
  type DeviceTier,
  type ConnectionSpeed,
  type ScreenSize,
  type DeviceCapabilities,
} from './utils/deviceDetection';

// Check-in status constants
export {
  CHECKIN_STATUSES,
  ENTRY_STATUSES,
  EXHIBITOR_ALLOWED_STATUSES,
  STAFF_CHECK_IN_STATUSES,
  isCheckInStatus,
  isEntryStatus,
  isExhibitorAllowedStatus,
  type CheckInStatus,
  type EntryStatus,
} from './constants/check-in-status';

// Trial display label (MYK9-704)
export { formatTrialLabel, TRIAL_LABEL_FALLBACK, type TrialLabelSource } from './utils/trialLabel';

// Legacy passcode derivation
export { generatePasscodesFromShowId, type ShowPasscodes } from './utils/passcodes';

// Nationals scoring constants
export {
  NATIONALS_SCORING,
  NATIONALS_VALIDATION,
  type NationalsScoringConstants,
  type NationalsValidationConstants,
} from './constants/nationals';

// Registry recording fee in force on a date, a dated table in code (MYK9-2044)
export {
  formatRecordingFeeAmount,
  RECORDING_FEE_RATES,
  RECORDING_FEE_RATES_KNOWN_THROUGH,
  recordingFeeRateInForce,
  toCalendarDate,
  type RecordingFeeRate,
} from './utils/recordingFeeRate';

// The premium's recording fee statement (MYK9-2044)
export {
  buildPremiumRecordingFee,
  formatCalendarDateLong,
  isLivePremiumTrial,
  premiumRecordingFeeDates,
  type PremiumRecordingFee,
  type PremiumRecordingFeeRate,
  type PremiumRecordingFeeTrial,
} from './utils/premiumRecordingFee';

// Result finality (MYK9-2709): posted and initialled
export { isResultFinal } from './helpers/resultFinality';
