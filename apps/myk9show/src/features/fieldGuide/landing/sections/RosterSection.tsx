import { entryCapacityPercent, formatEntryCount } from '@/features/_shared/landing/entryCount';
import { usePendingEntryCopy } from '@/features/_shared/landing/PendingEntryCopyContext';
import { GuideSection } from './GuideSection';

interface RosterSectionProps {
  entryCount: number | null;
  entryLimit: number | null;
}

/** How full a capped show is. Silent when the show has no total limit or was cancelled. */
export function RosterSection({ entryCount, entryLimit }: RosterSectionProps) {
  const cancelled = usePendingEntryCopy().kind === 'cancelled';
  if (entryLimit == null || cancelled) return null;
  const percent = entryCapacityPercent(entryCount, entryLimit);

  return (
    <GuideSection id="availability" title="Availability">
      <p className="fgl-address">
        {percent == null
          ? `Entry count unavailable. Entry limit ${entryLimit}.`
          : `${formatEntryCount(entryCount)} of ${entryLimit} entries received`}
      </p>
      {percent != null && (
        <div
          className="fgl-meter"
          role="progressbar"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`${percent}% of entry limit filled`}
        >
          <div style={{ width: `${percent}%` }} />
        </div>
      )}
    </GuideSection>
  );
}
