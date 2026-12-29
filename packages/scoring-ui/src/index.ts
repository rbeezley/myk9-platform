/**
 * @myk9/scoring-ui
 *
 * Shared UI hooks and utilities for dog show scoring.
 * Used by both myK9Q and myK9Show for consistent scoring experience.
 *
 * @example
 * ```typescript
 * import { useStopwatch } from '@myk9/scoring-ui';
 *
 * // Timer with auto-stop and warnings
 * const stopwatch = useStopwatch({
 *   maxTime: "3:00",
 *   level: "Novice",
 *   onTimeExpired: (time) => console.log('Time up:', time),
 * });
 * ```
 */

// Offline signal (MYK9-1744)
export {
  OfflineScoresIndicator,
  OFFLINE_SCORES_MESSAGE,
} from './components/OfflineScoresIndicator';

// Hooks
export { useStopwatch } from './hooks/useStopwatch';
export { useElementTimer } from './hooks/useElementTimer';
export { useScoresheetScoring } from './hooks/useScoresheetScoring';
export { useScoresheetLeave } from './hooks/useScoresheetLeave';

// Phase 1: Quick Win Hooks (Sprint 25)
export {
  useHapticFeedback,
  haptic,
  type HapticPattern,
  type HapticFeedbackAPI,
} from './hooks/useHapticFeedback';
export { useDebounce } from './hooks/useDebounce';
export { useIsTouchDevice } from './hooks/useIsTouchDevice';
export {
  useLongPress,
  type UseLongPressOptions,
  type LongPressHandlers,
} from './hooks/useLongPress';

// Utils
export {
  formatMilliseconds,
  formatSecondsToMMSS,
  formatSecondsToTime,
  formatTimeForDisplay,
  formatTimeLimitSeconds,
} from './utils/timeUtils';
export { resultLabel } from './utils/resultLabel';
export { buildResolvedClassRules, maxTimeForArea } from './utils/buildResolvedClassRules';
export {
  faultLimitFor,
  qualifiedFaultProblem,
  qualifiedTimeProblems,
  type FaultLimit,
} from './utils/qualifiedCheck';
export {
  getScoresheetComponent,
  registerScoresheet,
  resetScoresheetRegistry,
} from './utils/getScoresheetComponent';

// Types
export type {
  BaseEntry,
  TimerFormatOptions,
  StopwatchOptions,
  StopwatchReturn,
  ElementTimerReturn,
  ResolvedClassRules,
  ClassRuleFields,
} from './types';

export type {
  ScoresheetScoringConfig,
  ScoresheetScoringReturn,
  ValidationResult,
} from './hooks/useScoresheetScoring';

export type {
  QualifyingResult,
  NationalsResult,
  ExtendedResult,
  AreaScore,
  ScoreData,
  ScoresheetEntry,
  ScoresheetClassInfo,
  ScoresheetSportType,
  BaseScoresheetProps,
  LiveScoresheetProps,
} from './types';

// Components
export { ResultChoiceChips, type ResultChoiceChipsProps } from './components/ResultChoiceChips';
export { StopwatchTime, type StopwatchClock } from './components/StopwatchTime';
export { disqualifyHelpText } from './components/DisqualifyReason';
export { ScoresheetShell, type ScoresheetShellProps } from './components/ScoresheetShell';
export { ScoresheetHeader, type ScoresheetHeaderProps } from './components/ScoresheetHeader';
export {
  ScoresheetActionBar,
  type ScoresheetActionBarProps,
} from './components/ScoresheetActionBar';
export {
  ScoresheetActionBarRefContext,
  type ScoresheetActionBarRef,
} from './components/ScoresheetActionBarRefContext';
export {
  ScoresheetTimerCard,
  type ScoresheetTimerCardProps,
} from './components/ScoresheetTimerCard';
export { DurationInput, type DurationInputProps } from './components/DurationInput';
export { ClockTimeInput, type ClockTimeInputProps } from './components/ClockTimeInput';
export { ManualTimeField, type ManualTimeFieldProps } from './components/ManualTimeField';
export { FaultStepper, type FaultStepperProps } from './components/FaultStepper';
export {
  ScoreConfirmationDialog,
  timeRows,
  type ScoreConfirmationDialogProps,
  type ConfirmationRow,
} from './components/ScoreConfirmationDialog';

// Scoresheets - AKC
export { AKCScentWorkLiveScoresheet } from './components/scoresheets/AKC/AKCScentWorkLiveScoresheet';
export { AKCNationalsLiveScoresheet } from './components/scoresheets/AKC/AKCNationalsLiveScoresheet';
export { AKCFastCatLiveScoresheet } from './components/scoresheets/AKC/AKCFastCatLiveScoresheet';

// Scoresheets - UKC
export { UKCNoseworkLiveScoresheet } from './components/scoresheets/UKC/UKCNoseworkLiveScoresheet';
export { UKCRallyLiveScoresheet } from './components/scoresheets/UKC/UKCRallyLiveScoresheet';
export { UKCObedienceLiveScoresheet } from './components/scoresheets/UKC/UKCObedienceLiveScoresheet';

// Scoresheets - ASCA
export { ASCAScentDetectionLiveScoresheet } from './components/scoresheets/ASCA/ASCAScentDetectionLiveScoresheet';
