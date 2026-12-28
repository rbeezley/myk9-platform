import React from 'react';
import { Clock, Target, AlertTriangle, MapPin, Eye, Layers, Timer, Ruler } from 'lucide-react';
import { SlideOverPanel } from '@/components/panels/SlideOverPanel';
import { Badge } from '@/components/ui/badge';
import { useClassRequirements, type ClassRequirements } from '@/hooks/queries/useClassRequirements';
import { getClassSetupValue, getRegistrySportName, getSearchAreaSize } from '@/features/registries';
import { ClassTimeCard } from '@/features/at-show/slots/ClassTimeCard';
import { useLiveClasses } from '@/features/at-show/useLiveClasses';
import { usePerAreaMaxTimes } from '@/features/at-show/usePerAreaMaxTimes';
import { isRuleCurrent } from '@/services/replication/resolveClassTimeLimitRules';
import { hasNoThirtySecondWarning } from './hasNoThirtySecondWarning';
import { RequirementCard } from './RequirementCard';

interface ClassRequirementsPanelProps {
  open: boolean;
  onClose: () => void;
  organization: string | null;
  element: string;
  level: string;
  /**
   * The class, read live from this device's replica: its Time Limit card then shows the time the
   * class runs with (MYK9-2429), as Ringside and Show Desk do. Pass it only for an account session
   * (a guest never reads the device's stores). The shared card shows only once this device holds
   * the class's current rule and knows its scoresheet; until then, and without it, the card shows
   * the rulebook's time as before. The two sources are never mixed in one card.
   */
  classId?: string | undefined;
  /** The show's zone, for when the max time was set. */
  timeZone?: string | undefined;
}

/** Icon color mappings for requirement cards. */
const iconColors = {
  blue: 'bg-blue-500/15 text-blue-500',
  red: 'bg-red-500/15 text-red-500',
  amber: 'bg-amber-500/15 text-amber-500',
  emerald: 'bg-emerald-500/15 text-emerald-500',
  purple: 'bg-purple-500/15 text-purple-500',
  slate: 'bg-slate-500/15 text-slate-500',
} as const;

function buildTimeSubtitle(req: ClassRequirements): string | undefined {
  const parts = [
    req.time_type === 'range' ? 'Judge sets within range' : null,
    hasNoThirtySecondWarning(req) ? 'No 30-second warning' : null,
  ].filter(Boolean);
  return parts.length ? parts.join(' \u00b7 ') : undefined;
}

/** The judge setup sheet's search area size for the class, or null (MYK9-1738). */
function searchAreaSize(req: ClassRequirements): string | null {
  return getSearchAreaSize(req.organization, req.element, req.level);
}

/**
 * The odors the class may use, in the judge setup sheet's words so "and/or" is not flattened
 * into a list that reads as all required (MYK9-3715). Registries or classes the sheet has no
 * cell for show the rule row's list.
 */
function classOdors(req: ClassRequirements): string {
  return (
    getClassSetupValue(req.organization, req.element, req.level, 'odors') ??
    (req.odors ?? []).join(', ')
  );
}

/** Returns true if the requirements object has at least one card worth rendering. */
function hasAnyDisplayableData(req: ClassRequirements | null): boolean {
  if (!req) return false;
  return (
    !!req.time_limit_text ||
    !!req.hides ||
    (!!req.distractions && req.distractions !== '0') ||
    req.area_count > 1 ||
    req.has_blank ||
    req.timer_mode === 'dual' ||
    !!searchAreaSize(req) ||
    !!classOdors(req)
  );
}

/**
 * The requirement cards, shared by the secretary panel and the ringside
 * Requirements dialog (MYK9-1100). `leading` renders first and is the
 * class's one time card (MYK9-2362), so the rule's own Time Limit card is left out when it is given.
 */
export function ClassRequirementsCards({
  requirements,
  leading,
  className = 'space-y-3 p-6',
}: {
  requirements: ClassRequirements;
  leading?: React.ReactNode;
  className?: string;
}) {
  const areaSize = searchAreaSize(requirements);
  const odors = classOdors(requirements);
  return (
    <div className={className}>
      {leading}
      {/* Time Limit */}
      {!leading && requirements.time_limit_text && (
        <RequirementCard
          icon={<Clock className="h-4 w-4" />}
          colorClass={iconColors.blue}
          label="Time Limit"
          value={requirements.time_limit_text}
          subtitle={buildTimeSubtitle(requirements)}
        />
      )}

      {/* Hides */}
      {requirements.hides && (
        <RequirementCard
          icon={<Target className="h-4 w-4" />}
          colorClass={iconColors.red}
          label="Hides"
          value={requirements.hides}
          subtitle={
            requirements.hides_known
              ? 'Number of hides known to handler'
              : 'Number of hides unknown (blind)'
          }
        />
      )}

      {/* Distractions */}
      {requirements.distractions && requirements.distractions !== '0' && (
        <RequirementCard
          icon={<AlertTriangle className="h-4 w-4" />}
          colorClass={iconColors.amber}
          label="Distractions"
          value={requirements.distractions}
        />
      )}

      {/* Search Areas */}
      {requirements.area_count > 1 && (
        <RequirementCard
          icon={<MapPin className="h-4 w-4" />}
          colorClass={iconColors.purple}
          label="Search Areas"
          value={requirements.area_count}
        />
      )}

      {/* Search Area Size: the judge setup sheet's printed cell, so the two never disagree */}
      {areaSize && (
        <RequirementCard
          icon={<Ruler className="h-4 w-4" />}
          colorClass={iconColors.purple}
          label="Search Area Size"
          value={areaSize}
        />
      )}

      {/* Has Blank */}
      {requirements.has_blank && (
        <RequirementCard
          icon={<Eye className="h-4 w-4" />}
          colorClass={iconColors.slate}
          label="Blank Area"
          value="Yes"
          subtitle="May include an area with no hides"
        />
      )}

      {/* Timer Mode */}
      {requirements.timer_mode === 'dual' && (
        <RequirementCard
          icon={<Timer className="h-4 w-4" />}
          colorClass={iconColors.emerald}
          label="Timer Mode"
          value="Dual Timer"
          subtitle="Search time and call time tracked separately"
        />
      )}

      {/* Odors */}
      {odors && (
        <RequirementCard
          icon={<Target className="h-4 w-4" />}
          colorClass={iconColors.emerald}
          label="Odors"
          value={odors}
        />
      )}
    </div>
  );
}

export const ClassRequirementsPanel: React.FC<ClassRequirementsPanelProps> = ({
  open,
  onClose,
  organization,
  element,
  level,
  classId,
  timeZone,
}) => {
  const { requirements, isLoading: rulesLoading } = useClassRequirements({
    organization,
    element,
    level,
    enabled: open,
  });
  const live = useLiveClasses(classId ? [classId] : [], open && !!classId);
  const cls = live?.[0] ?? null;
  // Per-area times follow the class's scoresheet, as Ringside's do (AKC Scent Work, ASCA).
  const perArea = usePerAreaMaxTimes(
    cls?.trialId,
    cls?.name,
    open && !!cls,
    0,
    cls ? (cls.areaCount ?? 1) : undefined
  );
  // The time card is local: it shows as soon as the replica answers, without the rulebook.
  const timeCard =
    cls && isRuleCurrent(cls.timeLimitRule, cls) && perArea.status === 'ready' ? (
      <ClassTimeCard
        cls={cls}
        registry={organization ?? ''}
        perAreaTimes={perArea.perArea}
        timeZone={timeZone}
      />
    ) : undefined;
  const isLoading = (!!classId && live === null) || (rulesLoading && !timeCard);

  const headerActions = (
    <div className="flex items-center gap-1.5">
      {organization && (
        <Badge variant="outline" className="text-xs">
          {organization}
        </Badge>
      )}
      <Badge variant="secondary" className="text-xs">
        {element}
      </Badge>
      <Badge variant="secondary" className="text-xs">
        {level}
      </Badge>
    </div>
  );

  const footer = organization ? (
    <span className="text-xs text-muted-foreground">
      Source: {organization} {getRegistrySportName(organization)} Regulations
    </span>
  ) : undefined;

  return (
    <SlideOverPanel
      open={open}
      onClose={onClose}
      title="Class Requirements"
      size="md"
      headerActions={headerActions}
      footer={footer}
    >
      {isLoading ? (
        <div className="space-y-3 p-6">
          <p className="text-sm text-muted-foreground">Loading requirements...</p>
          <div className="space-y-3">
            {[1, 2, 3].map(i => (
              <div key={i} className="h-[72px] animate-pulse rounded-lg border bg-muted/50" />
            ))}
          </div>
        </div>
      ) : timeCard && !requirements ? (
        <div className="space-y-3 p-6">
          {timeCard}
          {rulesLoading && <p className="text-sm text-muted-foreground">Loading requirements...</p>}
        </div>
      ) : !requirements || (!timeCard && !hasAnyDisplayableData(requirements)) ? (
        <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
          <Layers className="h-10 w-10 text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">
            No requirements found for this class configuration
          </p>
        </div>
      ) : (
        <ClassRequirementsCards requirements={requirements} leading={timeCard} />
      )}
    </SlideOverPanel>
  );
};

export default ClassRequirementsPanel;
