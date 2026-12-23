import { CheckCircle2, XCircle } from 'lucide-react';
import { Chip } from '@/components/base/Chip';
import type { EnrichedShowEntry } from '@/hooks/useShowEntriesForUser';
import { formatFaultCount } from '@/features/_shared/faultLabel';
import { getExhibitorLifecycleReviewLabel } from '@/components/entries/management/reviewStateLabels';
import { getPendingResultLabel, getPulledStateLabel } from './entryResultDisplay';

/** One run's state or released result, in the words the day view and Results share. */
export function ResultChip({ entry, didNotRun }: { entry: EnrichedShowEntry; didNotRun: boolean }) {
  const reviewLabel = getExhibitorLifecycleReviewLabel(entry.entryStatus);
  if (reviewLabel) {
    return (
      <Chip color="stone" size="sm">
        {reviewLabel}
      </Chip>
    );
  }

  // A pulled dog carries no result and is not waiting on one (MYK9-1258).
  const pulledLabel = getPulledStateLabel(entry);
  if (pulledLabel) {
    return (
      <Chip color="stone" size="sm">
        {pulledLabel}
      </Chip>
    );
  }

  // A dog that never ran is not waiting on a result (MYK9-1109).
  const pendingLabel = didNotRun ? null : getPendingResultLabel(entry);

  if (pendingLabel) {
    return (
      <Chip color="stone" size="sm">
        {pendingLabel}
      </Chip>
    );
  }

  const result = entry.result;
  if (!result) return null;

  const { qualified, time, isPreliminary, faults } = result;
  // Same rule as the at-show Completed tab: faults only on a qualifying run.
  const faultLabel = qualified ? formatFaultCount(faults) : null;
  const faultSuffix = faultLabel ? ` · ${faultLabel}` : '';
  // MYK9-263/MYK9-805: an unreleased result reads "preliminary" here exactly
  // as it does on My Shows — the one result the schedule can still change.
  const preliminarySuffix = isPreliminary ? ' · preliminary' : '';
  if (qualified) {
    return (
      <Chip color="green" size="sm" leadingIcon={<CheckCircle2 className="h-3 w-3" />}>
        Q{time ? ` · ${time}` : ''}
        {faultSuffix}
        {preliminarySuffix}
      </Chip>
    );
  }
  return (
    <Chip color="red" size="sm" leadingIcon={<XCircle className="h-3 w-3" />}>
      NQ{preliminarySuffix}
    </Chip>
  );
}
