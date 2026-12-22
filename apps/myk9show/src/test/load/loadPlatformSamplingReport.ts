import type { PlatformObservation } from './loadEvaluation';

/**
 * Report wording for the platform sampler's two streams (MYK9-3258). A gate
 * value withheld for missed probes is shown as unavailable with its counts and
 * the observed lower bound, never as a bare NaN.
 */
export function describePeakConnections(platform: PlatformObservation | undefined): string {
  if (!platform) return 'missing';
  if (Number.isFinite(platform.peakConnections)) return String(platform.peakConnections);
  const sampling = platform.connectionSampling;
  const answered = sampling ? `${sampling.succeeded} of ${sampling.attempts} probes answered` : '';
  const observed =
    platform.observedPeakConnections !== undefined
      ? `observed at least ${platform.observedPeakConnections}`
      : '';
  const detail = [answered, observed].filter(Boolean).join('; ');
  return detail ? `unavailable (${detail})` : 'unavailable';
}

export function describeSamplingMisses(platform: PlatformObservation | undefined): string {
  if (!platform) return 'missing';
  const resource = platform.resourceSampling;
  let resourceText = resource
    ? listKinds(
        resource.failures.map(failure => ({
          kind: failure.status ? `${failure.kind} ${failure.status}` : failure.kind,
          count: failure.count,
        }))
      )
    : 'missing';
  const connection = platform.connectionSampling;
  let connectionText = 'missing';
  if (connection) {
    const missed = Math.max(0, connection.attempts - connection.succeeded);
    connectionText = connection.failures
      ? listKinds(connection.failures)
      : missed === 0
        ? 'none'
        : `${missed} (kinds not recorded)`;
    if (connection.longestGapMs !== undefined) {
      connectionText += `; longest gap ${(connection.longestGapMs / 1_000).toFixed(1)} s`;
    }
  }
  if (resource?.longestGapMs !== undefined) {
    resourceText += `; longest without new counters ${(resource.longestGapMs / 1_000).toFixed(1)} s`;
  }
  return `${resourceText} / ${connectionText}`;
}

function listKinds(failures: readonly { kind: string; count: number }[]): string {
  if (failures.length === 0) return 'none';
  return failures.map(failure => `${failure.kind} ×${failure.count}`).join(', ');
}
