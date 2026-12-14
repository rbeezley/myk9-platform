/**
 * What blocks Next on the Classes step because of a fee (MYK9-3044): a class fee below the
 * junior handler fee, which the server's `private.classes_junior_fee_limit` would refuse at
 * save (the save guard refuses it too, whichever way she reaches Review).
 */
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
  juniorFee: number | undefined
): ClassFeeIssue[] {
  const issues: ClassFeeIssue[] = [];
  collectFeeRows(trials).forEach((row, index) => {
    const message = juniorFeeConflict(row.fee, juniorFee);
    if (message)
      issues.push({ field: classFeeFieldId(index), message: `${row.className}: ${message}` });
  });
  return issues;
}
