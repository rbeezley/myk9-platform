import { CloudDownload, RefreshCw, ShieldCheck } from 'lucide-react';
import { useOfflineReadiness } from '@/features/offline-readiness/useOfflineReadiness';
import { judgeOfflineLineText } from './judgeOfflineLine';

interface JudgeOfflineLineProps {
  showId: string;
  /** Names the show when the judge has classes at more than one; omitted for a single show. */
  showName?: string | undefined;
  classCount: number;
  dogCount: number;
}

/**
 * One line under today's classes saying whether this device can score the show offline
 * (MYK9-2881). The verdict is `useOfflineReadiness`, the same signal behind the Ringside
 * "Offline copy" badge, so the two can never disagree. Not ready offers the same one-tap save.
 */
export function JudgeOfflineLine({
  showId,
  showName,
  classCount,
  dogCount,
}: JudgeOfflineLineProps) {
  const { readiness, priming, primeFailed, prime } = useOfflineReadiness(showId);
  const line = judgeOfflineLineText({ readiness, primeFailed, classCount, dogCount, showName });
  if (!line) return null;

  if (line.tone === 'ready') {
    return (
      <p
        role="status"
        data-testid="judge-offline-readiness"
        className="flex items-center gap-2 text-sm text-success"
      >
        <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden />
        {line.text}
      </p>
    );
  }

  return (
    <div
      role="status"
      data-testid="judge-offline-readiness"
      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-warning"
    >
      <span className="inline-flex items-center gap-2">
        <CloudDownload className="h-4 w-4 shrink-0" aria-hidden />
        {line.text}
      </span>
      <button
        type="button"
        onClick={() => void prime()}
        disabled={priming}
        className="inline-flex min-h-11 items-center gap-2 rounded-md border border-warning/30 bg-warning/10 px-3 text-sm hover:bg-warning/20 disabled:opacity-70"
      >
        {priming ? (
          <>
            <RefreshCw className="h-4 w-4 animate-spin" aria-hidden />
            Saving to this device…
          </>
        ) : primeFailed ? (
          'Try again'
        ) : (
          'Save to this device'
        )}
      </button>
    </div>
  );
}
