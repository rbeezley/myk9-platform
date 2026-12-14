import { WIZARD_STEP } from '@/store/wizardSteps';
import React, { useMemo } from 'react';
import { DollarSign, Edit } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { formatFee } from '@/utils/format';
import type { WizardState } from '@/store/wizardStore';
import { collectFeeRows, reviewFeeLines } from './wizardClassFees';

interface ReviewClassFeesProps {
  trials: WizardState['trials'];
  /** The show's pre-entry fee. */
  showFee: number;
  /** Goes to a wizard step; the fee grid is on step 2 (Classes). */
  onEdit: (step: number) => void;
}

/**
 * Review's "Entry fees as exhibitors will see them" (MYK9-3044): every class's pre-entry fee
 * and where it comes from, by the same rule checkout prices with (a class's own fee, else the
 * show's fee). Shown only while creating a new show, like the fee grid: an existing show's
 * draft does not carry its stored class fees, so they would read as the show fee here.
 */
export const ReviewClassFees: React.FC<ReviewClassFeesProps> = ({ trials, showFee, onEdit }) => {
  const lines = useMemo(() => reviewFeeLines(collectFeeRows(trials), showFee), [trials, showFee]);
  if (lines.length === 0) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <DollarSign className="h-5 w-5 shrink-0" />
            Entry fees as exhibitors will see them
          </div>
          <Button variant="ghost" size="touch" onClick={() => onEdit(WIZARD_STEP.CLASSES)}>
            <Edit className="h-4 w-4 mr-1" />
            Edit Fees
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Class</th>
              <th className="py-2 pr-3 font-medium">Fee</th>
              <th className="py-2 font-medium">Source</th>
            </tr>
          </thead>
          <tbody>
            {lines.map(line => (
              <tr key={`${line.source}|${line.amount}`} className="border-b last:border-b-0">
                <td className="py-2 pr-3">{line.classNames.join(', ')}</td>
                <td className="whitespace-nowrap py-2 pr-3 font-medium">
                  {formatFee(line.amount)}
                </td>
                <td className="whitespace-nowrap py-2 text-muted-foreground">{line.source}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-sm text-muted-foreground">
          Pre-entry fees. Fees can be changed later in Edit class.
        </p>
      </CardContent>
    </Card>
  );
};
