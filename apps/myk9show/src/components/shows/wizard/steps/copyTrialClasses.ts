/**
 * "Copy from another trial" on the Classes step (MYK9-3044): the target trial gets the source
 * trial's class list and judges. Fees are per class, not per trial, so a copy never changes a
 * fee: every class keeps the fee its class already has anywhere in the show.
 */
import { getWizardClassIdentityKey, type WizardClassItem } from './ClassSelectionStep.helpers';
import { withKnownFees } from './wizardClassFees';

export interface TrialCopyPlan {
  added: string[];
  removed: string[];
  /** The target trial's class list after the copy. */
  classes: WizardClassItem[];
}

const nameOf = (cls: WizardClassItem) => String(cls.customizations?.className ?? '') || 'Class';

export function planTrialCopy(
  source: readonly WizardClassItem[],
  target: readonly WizardClassItem[],
  fees: ReadonlyMap<string, number>
): TrialCopyPlan {
  const targetByKey = new Map(target.map(cls => [getWizardClassIdentityKey(cls), cls]));
  const sourceKeys = new Set(source.map(getWizardClassIdentityKey));

  const classes = source.map(sourceClass => {
    const kept = targetByKey.get(getWizardClassIdentityKey(sourceClass));
    const base = kept ?? sourceClass;
    // The source trial's judge, or none when the source class has none.
    const copied: WizardClassItem = {
      templateId: base.templateId,
      customizations: base.customizations,
    };
    if (sourceClass.judgeId) copied.judgeId = sourceClass.judgeId;
    return copied;
  });

  return {
    added: source.filter(cls => !targetByKey.has(getWizardClassIdentityKey(cls))).map(nameOf),
    removed: target.filter(cls => !sourceKeys.has(getWizardClassIdentityKey(cls))).map(nameOf),
    classes: withKnownFees(classes, fees),
  };
}

/** "Adds: Container, Buried." / "Adds: none." for the confirm card. */
export function describeNames(names: readonly string[]): string {
  return names.length === 0 ? 'none' : names.join(', ');
}
