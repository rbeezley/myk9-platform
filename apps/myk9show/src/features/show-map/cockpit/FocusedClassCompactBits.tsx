import { ClassStatusBadge } from './ClassOperationalControls';
import type { CockpitLifecycle } from './secretaryCockpitTypes';

/**
 * The header's status, with the class's values when no card says them (MYK9-1989): the status badge, then the class's facts,
 * expected start and actual timing. Editing them is Edit class.
 */
export function FocusedClassSummaryLine({
  lifecycle,
  parts,
}: {
  lifecycle: CockpitLifecycle | null;
  parts: readonly string[];
}) {
  return (
    <div
      className="flex min-w-0 flex-nowrap items-center gap-x-2 text-sm text-muted-foreground"
      data-testid="focused-class-summary"
    >
      <span className="shrink-0 whitespace-nowrap">
        <ClassStatusBadge lifecycle={lifecycle} />
      </span>
      {parts.length > 0 && (
        <span className="min-w-0 truncate" title={parts.join(' · ')}>
          {parts.join(' · ')}
        </span>
      )}
    </div>
  );
}
