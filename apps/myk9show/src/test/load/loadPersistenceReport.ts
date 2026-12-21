import type { PersistenceAttempt, PersistenceVerification } from './loadPersistence';

/**
 * Per-shard persisted-score lines for the evidence report (MYK9-3259). Shards that
 * wrote no scores are left out. Returns '' when there is nothing to show, or
 * markdown list lines each ending in a newline, so it can sit inside a list.
 */
export function describePersistenceVerifications(
  verifications: readonly PersistenceVerification[] | undefined
): string {
  const scoring = (verifications ?? []).filter(verification => verification.expected > 0);
  if (scoring.length === 0) return '';
  return scoring
    .map(verification => {
      const shard = Number.isSafeInteger(verification.shardIndex)
        ? `shard ${verification.shardIndex}`
        : 'this shard';
      const observed = verification.observed ?? 'unknown';
      const missing =
        verification.missingEntryIds.length > 0
          ? `; missing ${verification.missingEntryIds.join(', ')}`
          : '';
      return `  - Persisted scores ${shard}: ${verification.status.toUpperCase()} ${observed} / ${verification.expected}; reads ${describeAttempts(verification.attempts)}${missing}\n`;
    })
    .join('');
}

function describeAttempts(attempts: readonly PersistenceAttempt[]): string {
  if (attempts.length === 0) return 'none';
  return attempts
    .map(attempt => {
      const status = attempt.status > 0 ? ` ${attempt.status}` : '';
      const code = attempt.code ? ` ${attempt.code}` : '';
      return `+${seconds(attempt.startedAfterMs)} ${attempt.outcome}${status}${code} in ${seconds(attempt.durationMs)}`;
    })
    .join(', ');
}

function seconds(milliseconds: number): string {
  return `${Math.round(milliseconds / 100) / 10}s`;
}
