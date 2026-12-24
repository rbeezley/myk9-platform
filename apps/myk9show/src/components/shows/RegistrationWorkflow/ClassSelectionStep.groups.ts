/**
 * The class step's chips before any dog is applied: each trial's classes, grouped by element in
 * rulebook order, priced and marked closed. Pure; extracted from ClassSelectionStep.
 */
import { buildClassDisambiguator } from '@/features/_shared/classLabel';
import { compareLevelsByProgression } from '@/features/premium/pdf/bodies/classOrder';
import { resolveConfiguredRegistryId } from '@/features/registries';
import type { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import type { useEntryWindowTimezone } from '@/hooks/useEntryWindowTimezone';
import type { ClassAvailability } from '@/hooks/useClassAvailability';
import type { useShowStore } from '@/store/showStore';
import type { useTrialStore } from '@/store/trialStore';
import { CLASS_STATUS, normalizeClassStatus } from '@myk9/core';
import type { ElementGroup, RegistrationClassSource } from './ClassSelectionStep.types';
import { getClassFee, buildDisplayLabel } from './ClassSelectionStep.helpers';
import { getClassEntryWindow } from './ClassSelectionStep.availability';

type TrialState = ReturnType<typeof useTrialStore.getState>;

interface BuildParams {
  showTrials: TrialState['trials'];
  trialClasses: TrialState['trialClasses'];
  queryClasses: ReturnType<typeof useClassStoreCompat>['classes'];
  availabilityClasses: readonly ClassAvailability[];
  show: ReturnType<typeof useShowStore.getState>['shows'][number] | undefined;
  entryWindowTimezone: ReturnType<typeof useEntryWindowTimezone>['timeZone'];
  entryWindowTimezoneReady: boolean;
  isStaff: boolean;
}

export function buildClassesByTrialElement({
  showTrials,
  trialClasses,
  queryClasses,
  availabilityClasses,
  show,
  entryWindowTimezone,
  entryWindowTimezoneReady,
  isStaff,
}: BuildParams): Map<string, ElementGroup[]> {
  const result = new Map<string, ElementGroup[]>();
  // The fee tier is decided in the SHOW's timezone. `show` comes from the
  // show store and carries no zone, so this priced every chip in whatever
  // zone the browser happens to be in while the payment step and the server
  // used the show's own — a third answer to the one question MYK9-642 exists
  // to make singular (L-F2).
  // `entryWindowTimezoneReady`, not just the zone (N-F4). No chip renders in
  // that state today because `showTrials` comes from the same store and is
  // empty whenever the read is unfinished — but that is an invariant of the
  // store, not of this component, and the error branch already produces
  // "trials populated, not ready". Priced from an unresolved zone this would
  // be a third answer to the question MYK9-642 exists to make singular.
  const feeShow = show && entryWindowTimezoneReady ? { ...show, entryWindowTimezone } : undefined;
  const defaultFee = getClassFee(feeShow, { entryFee: undefined });

  // Keyed by class id, NOT read off the chosen source: the step prefers the
  // replicated class list, and only the availability read knows whether dogs
  // are in the ring. Looking it up here keeps the guard working on every
  // source rather than only the one the step falls back to (MYK9-516).
  const startedByClassId = new Map<string, boolean>(
    availabilityClasses.map(cls => [cls.classId, cls.hasStarted])
  );

  for (const trial of showTrials) {
    // Registry-aware so UKC/ASCA levels the wizard didn't previously know
    // (Superior, Elite, Open) sort by the rulebook's ladder rather than
    // falling out to alphabetical order (MYK9-825).
    const trialRegistryId = resolveConfiguredRegistryId(trial.registryId) ?? 'AKC';
    // Mapped rather than assigned straight through: `SyncableTrialClass`
    // spells the stored name `name`, and `RegistrationClassSource` spells it
    // `className`. Assigning the array directly type-checks — `className` is
    // optional — and silently leaves every name undefined, which disables the
    // disambiguator on the path this branch PREFERS over the two fallbacks
    // below. Found in review of #2196.
    const replicatedClasses: RegistrationClassSource[] = (trialClasses[trial.id] || []).map(
      cls => ({
        id: cls.id,
        element: cls.element,
        level: cls.level,
        section: cls.section,
        className: cls.name,
        status: cls.status,
        entryFee: cls.entryFee,
      })
    );
    const queryBackedClasses: RegistrationClassSource[] = queryClasses
      .filter(cls => cls.trialId === trial.id)
      .map(cls => ({
        id: cls.id,
        element: cls.element,
        level: cls.level,
        section: cls.section,
        className: cls.className,
        status: cls.status,
        entryFee: cls.entryFee,
      }));
    const availabilityBackedClasses: RegistrationClassSource[] = availabilityClasses
      .filter(cls => cls.trialId === trial.id)
      .map(cls => ({
        id: cls.classId,
        element: cls.element ?? undefined,
        level: cls.level,
        section: cls.section ?? undefined,
        className: cls.className,
        status: cls.status ?? undefined,
        entryFee: cls.entryFee ?? undefined,
      }));
    const classes =
      replicatedClasses.length > 0
        ? replicatedClasses
        : queryBackedClasses.length > 0
          ? queryBackedClasses
          : availabilityBackedClasses;
    const elementMap = new Map<
      string,
      {
        classId: string;
        className: string;
        level: string;
        section: string;
        displayLabel: string;
        fee: number;
        isClassClosed: boolean;
        classClosedReason: string | null;
        isCancelled: boolean;
      }[]
    >();

    const sorted = classes.slice().sort((a, b) => {
      const elemCmp = (a.element || '').localeCompare(b.element || '');
      if (elemCmp !== 0) return elemCmp;
      const levelCmp = compareLevelsByProgression(a.level || '', b.level || '', trialRegistryId);
      if (levelCmp !== 0) return levelCmp;
      return (a.section || '').localeCompare(b.section || '');
    });

    // Scoped to this trial's classes: two chips only compete for one label
    // within the trial the exhibitor is choosing from. Returns '' unless a
    // class would otherwise be indistinguishable from a different one, so
    // ordinary chips keep reading "Novice B" rather than repeating the
    // class's stored name back at the reader.
    const disambiguate = buildClassDisambiguator(
      sorted.map(cls => ({
        name: cls.className,
        element: cls.element || cls.className || 'Class',
        level: cls.level || cls.className || 'Class',
        section: cls.section,
      }))
    );

    for (const cls of sorted) {
      const level = cls.level || cls.className || 'Class';
      const element = cls.element || cls.className || 'Class';
      const displayLabel = buildDisplayLabel(
        level,
        cls.section,
        disambiguate({ name: cls.className, element, level, section: cls.section })
      );
      // A class the judge has already started is not enterable, whatever the
      // entry-close DATE says (MYK9-516). Staff keep taking gate entries.
      const entryWindow = getClassEntryWindow({
        status: cls.status,
        hasStarted: startedByClassId.get(cls.id) ?? false,
        isStaff,
      });
      const entry = {
        classId: cls.id,
        className: cls.className || '',
        level,
        section: cls.section || '',
        displayLabel: displayLabel ?? '',
        // MYK9-3160: the class's own fee wins, by the rule the Entries panel and checkout use.
        // A non-positive fee is "none of its own", kept out so an unready show still prices
        // as before rather than as $0.
        fee: getClassFee(feeShow, {
          entryFee: cls.entryFee && cls.entryFee > 0 ? cls.entryFee : undefined,
        }),
        isClassClosed: !entryWindow.enterable,
        isCancelled: normalizeClassStatus(cls.status ?? '') === CLASS_STATUS.CANCELLED,
        classClosedReason: entryWindow.reason,
      };
      const existing = elementMap.get(element);
      if (existing) {
        existing.push(entry);
      } else {
        elementMap.set(element, [entry]);
      }
    }

    const elementGroups: ElementGroup[] = [];
    for (const [element, classEntries] of elementMap) {
      const isSingleClass = classEntries.length === 1 && !classEntries[0].displayLabel;
      elementGroups.push({
        element,
        fee: defaultFee,
        levels: classEntries.map(entry => ({
          ...entry,
          isSelected: false,
          isAlreadyEntered: false,
        })),
        isSingleClass,
      });
    }

    result.set(trial.id, elementGroups);
  }

  return result;
}
