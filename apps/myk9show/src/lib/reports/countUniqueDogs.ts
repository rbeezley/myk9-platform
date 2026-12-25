import type { ReportEntry } from './types';

/**
 * How many different dogs are entered. Counted by dog id (MYK9-3527): call names
 * repeat. The number/name fallback only covers a row with no dog id.
 */
export function countUniqueDogs(entries: readonly ReportEntry[]): number {
  return new Set(entries.map(e => e.dogId ?? e.registrationNumber ?? e.callName)).size;
}
