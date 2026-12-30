import { buildResolvedClassRules, qualifiedTimeProblems, type FaultLimit } from '@myk9/scoring-ui';
import { parseDuration } from '@myk9/core';

/** Display codes used in UI buttons */
export type PaperResult = 'Q' | 'NQ' | 'ABS' | 'EX' | 'DQ';

export const PAPER_NQ_REASONS = [
  'Incorrect Call',
  'Max Time',
  'Point to Hide',
  'Harsh Correction',
  'Significant Disruption',
] as const;

export const PAPER_EXCUSED_REASONS = [
  'Dog Eliminated in Area',
  'Handler Request',
  'Out of Control',
  'Overly Stressed',
  'Other',
] as const;

export function resultRequiresReason(result: PaperResult | null): result is 'NQ' | 'EX' | 'DQ' {
  return result === 'NQ' || result === 'EX' || result === 'DQ';
}

export function getReasonOptions(result: PaperResult | null): readonly string[] {
  if (result === 'NQ') return PAPER_NQ_REASONS;
  if (result === 'EX') return PAPER_EXCUSED_REASONS;
  // A DQ's reason is free text ("brief description", AKC Ch.3 s.36), not a preset.
  return [];
}

/** Layout mode — persisted in localStorage */
export type PaperScoringMode = 'split' | 'sequential';

/** Whether to show a time field for non-qualifying results */
export type TimeRecordMode = 'q-only' | 'all-runs';

/** Pre-selected result that is highlighted (but not saved) when a dog's panel opens */
export type PreFillOption = 'none' | 'Q' | 'NQ';

export interface SessionSettings {
  preFill: PreFillOption;
  timeRecordMode: TimeRecordMode;
}

export const DEFAULT_SESSION_SETTINGS: SessionSettings = {
  preFill: 'none',
  timeRecordMode: 'q-only',
};

/**
 * A paper-scoring time field's text as seconds, read by the shared duration parser
 * (MYK9-1503): "12345" and "1:23.45" are both 83.45. Empty, zero and unreadable text
 * are 0; the panel refuses to save unreadable text, so 0 never stands for it.
 */
export function digitsToSeconds(input: string): number {
  const parsed = parseDuration(input, 'search');
  return parsed.ok ? parsed.seconds : 0;
}

/** localStorage key for persisting mode preference per user */
export function modeStorageKey(userId: string): string {
  return `paper-scoring-mode:${userId}`;
}

/** Sort entries by exhibitorOrder ascending (stable copy). */
export function sortByExhibitorOrder<T extends { exhibitorOrder: number }>(entries: T[]): T[] {
  return [...entries].sort((a, b) => a.exhibitorOrder - b.exhibitorOrder);
}

/** What a desk Qualified needs for its time in this class (MYK9-3716). */
export interface DeskTimeRule {
  /** A timed (scent) class: the server refuses a Qualified with no time. */
  required: boolean;
  /** The most the single time field may read for a Qualified; omit when there is no limit. */
  maxTimeSeconds?: number | undefined;
  /** Areas 1 to 3 as the server limits them, for times a correction keeps (MYK9-3789). */
  areaLimitSeconds?: number[] | undefined;
  /** The registry's most faults for a Qualified; omit when it has none. */
  faultLimit?: FaultLimit | undefined;
}

/**
 * Why a Qualified cannot be saved yet, else null: the ringside sheet's own check and words,
 * so the desk never shows as saved a score the server will refuse (MYK9-2005).
 */
export function deskQualifiedTimeProblem(
  result: PaperResult | null,
  timeDigits: string,
  rule: DeskTimeRule | undefined
): string | null {
  if (result !== 'Q' || !rule?.required) return null;
  const rules = buildResolvedClassRules({ timeLimitSeconds: rule.maxTimeSeconds ?? 0 });
  return qualifiedTimeProblems([{ time: timeDigits }], rules)[0] ?? null;
}
