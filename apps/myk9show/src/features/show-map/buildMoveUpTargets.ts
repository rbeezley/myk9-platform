/**
 * Change-class target builder for the Overview and Show Desk dialog. The rule
 * itself (every not-complete class in every trial that the dog is not already
 * entered in) lives in `@/utils/changeClassTargets`; this adds the Show Map
 * labels and trial detail (MYK9-1265).
 */
import { formatTrialLabel } from '@myk9/core';
import {
  buildClassDisambiguatorsByGroup,
  buildFullClassLabel,
} from '@/features/_shared/classLabel';
import { entryHoldsDogInClass, selectChangeClassTargets } from '@/utils/changeClassTargets';
import type { ShowMapMoveUpTarget } from './ShowMapMoveUpDialog';
import type { BuildShowMapTreeInput, ShowMapEntryInput } from './showMapTypes';

function readId(record: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value) return value;
  }
  return undefined;
}

/**
 * Classes this dog already holds a live entry in (never a valid target).
 * The class `openEntryId` was moved from stays out too, because going back there
 * is "Move back", not a new move.
 */
export function classIdsEnteredByDog(
  entries: readonly ShowMapEntryInput[],
  dogId: string | undefined,
  openEntryId?: string | undefined
): ReadonlySet<string> {
  const ids = new Set<string>();
  if (!dogId) return ids;
  const open = openEntryId ? entries.find(e => readId(e, 'id') === openEntryId) : undefined;
  const movedFromEntryId = open && readId(open, 'moved_from_entry_id', 'movedFromEntryId');
  for (const entry of entries) {
    const dog = entry.dog;
    const entryDogId =
      (dog && typeof dog === 'object' ? readId(dog as Record<string, unknown>, 'id') : undefined) ??
      readId(entry, 'dog_id', 'dogId');
    const classId = readId(entry, 'class_id', 'classId');
    const isMoveBack = Boolean(movedFromEntryId) && readId(entry, 'id') === movedFromEntryId;
    if (entryDogId === dogId && classId && (isMoveBack || entryHoldsDogInClass(entry))) {
      ids.add(classId);
    }
  }
  return ids;
}

/**
 * The Change class label for a class: composed from element + level + section (plus a same-trial
 * disambiguator), never trusted from the stored name. The target list and the dialog's "Current
 * class" both use it, so they always agree (MYK9-1385). A collision is a question about classes in
 * the SAME trial (MYK9-805).
 */
export function buildMoveUpClassLabeler(
  classes: BuildShowMapTreeInput['classes']
): (cls: BuildShowMapTreeInput['classes'][number]) => string {
  const disambiguatorFor = buildClassDisambiguatorsByGroup(classes, cls => cls.trialId);
  return cls => {
    const identity = {
      name: cls.name,
      element: cls.element,
      level: cls.level,
      section: cls.section,
    };
    return buildFullClassLabel(identity, disambiguatorFor(cls.trialId)(identity), cls.name);
  };
}

/**
 * When `availableSpotsByClassId` is supplied, a class with no free seat stays
 * listed, flagged `isFull`. Capacity is advisory: the write path refuses a full
 * class either way. Classes in the source class's own trial are listed first.
 */
export function buildMoveUpTargets(
  classes: BuildShowMapTreeInput['classes'],
  currentClassId: string | undefined,
  enteredClassIds: ReadonlySet<string> = new Set(),
  availableSpotsByClassId?: ReadonlyMap<string, number>
): ShowMapMoveUpTarget[] {
  const targets = selectChangeClassTargets(classes, currentClassId, enteredClassIds, cls =>
    availableSpotsByClassId?.get(cls.id)
  );
  const labelFor = buildMoveUpClassLabeler(classes);

  const orderKey = (cls: (typeof targets)[number]['cls']) =>
    `${cls.trialDate ?? ''}|${cls.trialNumber ?? ''}|${cls.trialId}`;

  // The common change is a move-up inside the dog's own trial, so those come first.
  const currentTrialId = classes.find(cls => cls.id === currentClassId)?.trialId;

  return targets
    .map(({ cls, isFull }) => {
      return {
        key: `${cls.trialId === currentTrialId ? '0' : '1'}|${orderKey(cls)}`,
        target: {
          id: cls.id,
          isFull,
          label: labelFor(cls),
          detail: [
            cls.trialDate,
            cls.trialName || cls.trialNumber
              ? formatTrialLabel({ name: cls.trialName, trialNumber: cls.trialNumber })
              : undefined,
          ]
            .filter(Boolean)
            .join(' · '),
        },
      };
    })
    .sort((a, b) => a.key.localeCompare(b.key) || a.target.label.localeCompare(b.target.label))
    .map(item => item.target);
}
