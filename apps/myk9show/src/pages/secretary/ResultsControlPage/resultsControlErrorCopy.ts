/**
 * MYK9-1844: what the self check-in controls say when a setting does not save. The words match
 * the screen's own labels ("Self check-in", "Reset"). Every save is an upsert, so trying again is
 * harmless even when a slow save did land after the screen gave up on it.
 */
import { SHOW_SETTINGS_COPY } from '@/hooks/mutations/showSettingsErrorCopy';

export const RESULTS_CONTROL_COPY = {
  checkinFailed: SHOW_SETTINGS_COPY.showCheckinFailed,
} as const;

export type ResultsSettingLevel = 'trial' | 'class';
export type ResultsSettingFacet = 'checkin';

const FACET_WORDS: Record<ResultsSettingFacet, string> = {
  checkin: 'self check-in',
};

/** A trial's or class's own check-in choice did not save. */
export function resultsSettingSaveFailed(
  level: ResultsSettingLevel,
  facet: ResultsSettingFacet
): string {
  return `We couldn't save the ${FACET_WORDS[facet]} for this ${level}. Try again.`;
}

/** Resetting a trial or class back to the setting above it did not save. */
export function resultsSettingResetFailed(
  level: ResultsSettingLevel,
  facet: ResultsSettingFacet
): string {
  return `We couldn't reset the ${FACET_WORDS[facet]} for this ${level}. Try again.`;
}
