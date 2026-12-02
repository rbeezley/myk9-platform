/**
 * OverrideTree — the trial→class hierarchy for self check-in overrides (Show Desk › Self check-in).
 *
 * Each row shows its own status label and gets its own reset. Results visibility used to be a
 * second facet here; since MYK9-2709 every show follows one rule (results show once the class is
 * posted), so there is nothing left to override.
 */

import { useId, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import {
  useUpdateTrialOverride,
  useUpdateClassOverride,
  useResetOverride,
} from '@/hooks/mutations/useShowSettingsMutations';
import { useConnectionHint } from '@/hooks/useConnectionHint';
import type {
  ShowSettings,
  TrialOverrideEntry,
  ClassOverrideEntry,
} from '@/hooks/queries/useShowSettingsDatabase';
import {
  buildClassDisambiguatorsByGroup,
  buildFullClassLabel,
} from '@/features/_shared/classLabel';
import {
  resolveTrialCheckin,
  resolveClassCheckin,
  countOverriddenClasses,
  type CheckinFacet,
} from './overrideTreeUtils';
import { resultsSettingResetFailed, resultsSettingSaveFailed } from './resultsControlErrorCopy';

interface OverrideTreeProps {
  showId: string;
  settings: ShowSettings;
  trials: Array<{ id: string; name?: string | undefined }>;
  classes: Array<{
    id: string;
    trialId: string;
    name?: string | undefined;
    element?: string | undefined;
    level?: string | undefined;
    section?: string | undefined;
    className?: string | undefined;
  }>;
  trialOverrides: TrialOverrideEntry[];
  classOverrides: ClassOverrideEntry[];
  selectedClasses: Set<string>;
  onToggleClass: (classId: string) => void;
  onToggleAllInTrial: (trialId: string, classIds: string[]) => void;
}

/**
 * The canonical full class label ("Container Novice A"), the same composer the
 * Show Desk cockpit uses, so a row never degrades to a bare level ("Novice").
 */
function buildOverrideClassLabeler(classes: OverrideTreeProps['classes']) {
  const identityOf = (cls: OverrideTreeProps['classes'][number]) => ({
    trialId: cls.trialId,
    name: cls.className ?? cls.name,
    element: cls.element,
    level: cls.level,
    section: cls.section,
  });
  const disambiguatorFor = buildClassDisambiguatorsByGroup(classes.map(identityOf), c => c.trialId);
  return (cls: OverrideTreeProps['classes'][number]): string => {
    const identity = identityOf(cls);
    return buildFullClassLabel(identity, disambiguatorFor(cls.trialId)(identity), identity.name);
  };
}

interface CheckinControlsProps {
  name: string;
  checkin: CheckinFacet;
  onToggle: (enabled: boolean) => void;
  onReset: () => void;
  mutating: boolean;
  /** Set when offline — overrides every control's title with "Needs a connection". */
  connectionHint: string | undefined;
}

const CONNECTION_HINT_ID = 'override-tree-connection-hint';

function CheckinControls({
  name,
  checkin,
  onToggle,
  onReset,
  mutating,
  connectionHint,
}: CheckinControlsProps) {
  const switchId = useId();
  const describedBy = connectionHint ? CONNECTION_HINT_ID : undefined;
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center justify-start gap-1 sm:w-auto sm:flex-nowrap sm:justify-end sm:gap-2">
      {/* 44px tap row wraps the ~20px switch without resizing it. */}
      <label
        htmlFor={switchId}
        className="flex min-h-[44px] min-w-[44px] cursor-pointer items-center justify-center"
        title={connectionHint}
      >
        <Switch
          id={switchId}
          aria-label={`Self check-in for ${name}`}
          aria-describedby={describedBy}
          checked={checkin.effective}
          onCheckedChange={onToggle}
          disabled={mutating}
        />
      </label>
      {checkin.hasOverride && (
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={`Reset check-in for ${name}`}
          aria-describedby={describedBy}
          title={connectionHint ?? `Reset check-in for ${name}`}
          onClick={onReset}
          disabled={mutating}
        >
          <RotateCcw className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

function CheckinStatus({ checkin }: { checkin: CheckinFacet }) {
  return <p className="text-xs text-muted-foreground">Check-in: {checkin.label}</p>;
}

export function OverrideTree({
  showId,
  settings,
  trials,
  classes,
  trialOverrides,
  classOverrides,
  selectedClasses,
  onToggleClass,
  onToggleAllInTrial,
}: OverrideTreeProps) {
  const updateTrialOverride = useUpdateTrialOverride();
  const updateClassOverride = useUpdateClassOverride();
  const resetOverride = useResetOverride();
  const connectionHint = useConnectionHint();
  const labelFor = useMemo(() => buildOverrideClassLabeler(classes), [classes]);

  const mutating =
    updateTrialOverride.isPending ||
    updateClassOverride.isPending ||
    resetOverride.isPending ||
    Boolean(connectionHint);

  if (trials.length === 0) return null;

  const trialOverrideById = new Map(trialOverrides.map(o => [o.trialId, o]));
  const classOverrideById = new Map(classOverrides.map(o => [o.classId, o]));

  function setTrialCheckin(trialId: string, enabled: boolean) {
    updateTrialOverride.mutate(
      { trialId, showId, selfCheckinEnabled: enabled },
      {
        onSuccess: () => toast.success('Trial check-in override saved'),
        onError: () => toast.error(resultsSettingSaveFailed('trial', 'checkin')),
      }
    );
  }

  function resetTrial(trialId: string) {
    resetOverride.mutate(
      { entityId: trialId, showId, level: 'trial', facet: 'checkin' },
      {
        onSuccess: () => toast.success('Trial check-in reset to show default'),
        onError: () => toast.error(resultsSettingResetFailed('trial', 'checkin')),
      }
    );
  }

  function setClassCheckin(classId: string, trialId: string, enabled: boolean) {
    updateClassOverride.mutate(
      { classId, trialId, showId, selfCheckinEnabled: enabled },
      {
        onSuccess: () => toast.success('Class check-in override saved'),
        onError: () => toast.error(resultsSettingSaveFailed('class', 'checkin')),
      }
    );
  }

  function resetClass(classId: string) {
    resetOverride.mutate(
      { entityId: classId, showId, level: 'class', facet: 'checkin' },
      {
        onSuccess: () => toast.success('Class check-in reset to inherited'),
        onError: () => toast.error(resultsSettingResetFailed('class', 'checkin')),
      }
    );
  }

  return (
    <div className="space-y-3">
      <Separator />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Trial &amp; class overrides</h3>
        {connectionHint && (
          <span className="text-xs text-muted-foreground" role="status" id={CONNECTION_HINT_ID}>
            {connectionHint} — trial and class overrides are read-only until you&apos;re back
            online.
          </span>
        )}
      </div>
      {trials.map(trial => {
        const trialClasses = classes.filter(c => c.trialId === trial.id);
        const trialOverride = trialOverrideById.get(trial.id);
        const trialCheckin = resolveTrialCheckin(settings, trialOverride);
        const trialClassIds = trialClasses.map(c => c.id);
        const allSelected =
          trialClassIds.length > 0 && trialClassIds.every(id => selectedClasses.has(id));
        const overrideCount = countOverriddenClasses(trialClassIds, classOverrides);

        return (
          <Collapsible key={trial.id} className="rounded-md border">
            {/* Trial header: chevron+name is the ONLY collapsible trigger; the
                controls live outside it to avoid nested interactive elements. */}
            <div className="flex flex-col gap-2 px-3 py-2 sm:flex-row sm:items-center sm:justify-between">
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&[data-state=open]>svg]:rotate-180"
                >
                  <ChevronDown className="h-4 w-4 shrink-0 transition-transform" />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="max-w-full truncate text-sm font-medium" title={trial.name}>
                        {trial.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {trialClasses.length} {trialClasses.length === 1 ? 'class' : 'classes'}
                        {overrideCount > 0 && ` · ${overrideCount} overridden`}
                      </span>
                    </span>
                    <CheckinStatus checkin={trialCheckin} />
                  </span>
                </button>
              </CollapsibleTrigger>
              <CheckinControls
                name={trial.name ?? ''}
                checkin={trialCheckin}
                onToggle={v => setTrialCheckin(trial.id, v)}
                onReset={() => resetTrial(trial.id)}
                mutating={mutating}
                connectionHint={connectionHint}
              />
            </div>

            {trialClasses.length > 0 && (
              <CollapsibleContent>
                <div className="border-t px-3 pb-2 pt-1">
                  <div className="flex items-center gap-2 px-3 py-1">
                    <Checkbox
                      // 16px intrinsic. The pseudo-element extends the hit area to
                      // the 44px floor without changing the visual size, matching
                      // the treatment the Switch beside it already had.
                      className="relative before:absolute before:-inset-[15px] before:content-['']"
                      checked={allSelected}
                      onCheckedChange={() => onToggleAllInTrial(trial.id, trialClassIds)}
                      aria-label={`Select all classes in ${trial.name}`}
                    />
                    <span className="text-xs text-muted-foreground">Select all</span>
                  </div>
                  {trialClasses.map(cls => {
                    const className = labelFor(cls);
                    const classCheckin = resolveClassCheckin(
                      settings,
                      classOverrideById.get(cls.id),
                      trialOverride
                    );

                    return (
                      <div
                        key={cls.id}
                        className="flex flex-col gap-2 rounded-md border px-3 py-2 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <Checkbox
                            className="relative before:absolute before:-inset-[15px] before:content-['']"
                            checked={selectedClasses.has(cls.id)}
                            onCheckedChange={() => onToggleClass(cls.id)}
                            aria-label={`Select ${className}`}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium" title={className}>
                              {className}
                            </p>
                            <CheckinStatus checkin={classCheckin} />
                          </div>
                        </div>
                        <CheckinControls
                          name={className}
                          checkin={classCheckin}
                          onToggle={v => setClassCheckin(cls.id, trial.id, v)}
                          onReset={() => resetClass(cls.id)}
                          mutating={mutating}
                          connectionHint={connectionHint}
                        />
                      </div>
                    );
                  })}
                </div>
              </CollapsibleContent>
            )}
          </Collapsible>
        );
      })}
    </div>
  );
}
