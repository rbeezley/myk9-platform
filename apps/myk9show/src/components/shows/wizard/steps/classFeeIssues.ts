/**
 * What blocks Next on the Classes step because of a fee (MYK9-3044): a box still holding an
 * amount that is not a fee, or a class fee below the junior handler fee, which the server's
 * `private.classes_junior_fee_limit` would refuse at save.
 */
import { useClassFeeDraftStore } from './classFeeDraftStore';
import {
  classFeeFieldId,
  collectFeeRows,
  juniorFeeConflict,
  type FeeTrial,
} from './wizardClassFees';

export interface ClassFeeIssue {
  field: string;
  message: string;
}

export function classFeeIssues(
  trials: readonly FeeTrial[],
  juniorFee: number | undefined,
  invalid: Readonly<Record<string, string>> = useClassFeeDraftStore.getState().invalid
): ClassFeeIssue[] {
  const issues: ClassFeeIssue[] = [];
  collectFeeRows(trials).forEach((row, index) => {
    const message = invalid[row.key] ?? juniorFeeConflict(row.fee, juniorFee);
    if (message)
      issues.push({ field: classFeeFieldId(index), message: `${row.className}: ${message}` });
  });
  return issues;
}
