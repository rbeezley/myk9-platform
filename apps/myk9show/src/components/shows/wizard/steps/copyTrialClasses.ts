/**
 * "Copy from another trial" on the Classes step (MYK9-3044): what the copy will change, shown
 * before it is applied. The copy itself picks the source trial's classes through the step's
 * own selection path, so fees (one per class, MYK9-3044) and judges (one per class name in
 * this wizard) come out exactly as if she had picked those classes by hand.
 */
import { getWizardClassIdentityKey, type WizardClassItem } from './ClassSelectionStep.helpers';

export interface TrialCopyPreview {
  added: string[];
  removed: string[];
}

const keyOf = (cls: WizardClassItem) =>
  getWizardClassIdentityKey({ ...cls, customizations: cls.customizations ?? {} });
const nameOf = (cls: WizardClassItem) => String(cls.customizations?.className ?? '') || 'Class';

export function previewTrialCopy(
  source: readonly WizardClassItem[],
  target: readonly WizardClassItem[]
): TrialCopyPreview {
  const sourceKeys = new Set(source.map(keyOf));
  const targetKeys = new Set(target.map(keyOf));
  return {
    added: source.filter(cls => !targetKeys.has(keyOf(cls))).map(nameOf),
    removed: target.filter(cls => !sourceKeys.has(keyOf(cls))).map(nameOf),
  };
}

/** "Adds: Container, Buried." / "Adds: none." for the confirm card. */
export function describeNames(names: readonly string[]): string {
  return names.length === 0 ? 'none' : names.join(', ');
}
