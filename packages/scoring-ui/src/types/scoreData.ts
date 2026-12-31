import type { ReactNode } from 'react';

/** Qualifying result options */
export type QualifyingResult = 'Q' | 'NQ' | 'EX' | 'DQ' | 'ABS';

/** Extended results for Nationals scoresheets */
export type NationalsResult = '1st' | '2nd' | '3rd' | '4th';
export type ExtendedResult = QualifyingResult | NationalsResult;

/** Area score state managed by useScoresheetScoring */
export interface AreaScore {
  areaName: string;
  time: string;
  found: boolean;
  correct: boolean;
  faultCount?: number;
}

/** Universal output from all scoresheet variants */
export interface ScoreData {
  resultText: string;
  searchTime: string;
  nonQualifyingReason?: string;
  areas: Record<string, string>;
  areaTimes: string[];
  correctCount: number;
  incorrectCount: number;
  faultCount: number;
  finishCallErrors: number;
  points: number;
  element?: string;
  level?: string;
}

/** Universal input for all scoresheet variants */
export interface ScoresheetEntry {
  id: string;
  armband: number;
  dogName: string;
  /** Shown under the call name on the dog card (MYK9-1086). */
  breed?: string;
  handlerName: string;
  /** The handler's description of the dog's alert (MYK9-3828). */
  alertBehavior?: string;
  className: string;
  element?: string;
  level?: string;
  section?: string;
  existingScore?: ScoreData;
  /** The entry already has a saved score, even where the sheet cannot reopen it. */
  hasSavedScore?: boolean;
}

/** Class info passed to scoresheets */
export interface ScoresheetClassInfo {
  element: string;
  level: string;
  section?: string;
  trialDate?: string;
  /** trials.name — the display label (MYK9-704); trialNumber is only its fallback. */
  trialName?: string;
  trialNumber?: string;
  /** Shown in the scoresheet header beside the class (MYK9-1086). */
  judgeName?: string;
}

/** Sport type identifier */
export type ScoresheetSportType =
  | 'AKC_SCENT_WORK'
  | 'AKC_SCENT_WORK_NATIONAL'
  | 'AKC_FASTCAT'
  | 'UKC_NOSEWORK'
  | 'UKC_OBEDIENCE'
  | 'UKC_RALLY'
  | 'ASCA_SCENT_DETECTION';

/** Shared props for all scoresheet components */
export interface BaseScoresheetProps {
  entry: ScoresheetEntry;
  classInfo: ScoresheetClassInfo;
  rules: import('./resolvedClassRules').ResolvedClassRules;
  onSubmit: (scoreData: ScoreData) => void | Promise<void>;
  onBack: () => void;
  /** Parent screen's name on the Up control ("Entries" by default). */
  backLabel?: string;
  /** Reports whether leaving would lose work; lets the host guard the back gesture too. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Extra controls shown at the right end of the scoresheet header (e.g. mute timer sounds). */
  headerActions?: ReactNode;
}

/** Additional props for LiveScoresheet variants */
export interface LiveScoresheetProps extends BaseScoresheetProps {
  /** Called when the judge starts a timed run. */
  onRunStart?: () => void;
  onWarningChime?: () => void;
  onVoiceAnnouncement?: (secondsRemaining: number) => void;
  enableVoiceAnnouncements?: boolean;
}
