import React from 'react';
import { Edit, ListOrdered } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useWizardStore } from '@/store/wizardStore';
import { WIZARD_STEP } from '@/store/wizardSteps';
import { formatEntryDay, formatEntryMoment } from '@/features/_shared/entryWindowMoment';
import { wizardDrawPeriodProblem, wizardDrawWindowProblem } from './wizardDrawProblems';
import {
  DEFAULT_ENTRY_ACCEPTANCE,
  isDefaultEntryAcceptance,
} from '@/store/wizardStore.entryAcceptance';

/** Review's "How entries are accepted" card (MYK9-3185): shown only when the secretary chose something. */
export const ReviewEntryAcceptance: React.FC<{ onEdit: (step: number) => void }> = ({ onEdit }) => {
  const choice = useWizardStore(state => state.entryAcceptance);
  const show = useWizardStore(state => state.show);
  if (isDefaultEntryAcceptance(choice)) return null;
  const accepted = choice ?? DEFAULT_ENTRY_ACCEPTANCE;
  const { entryMethod, allowWaitlists, waitlistLimit } = accepted;
  const drawn = entryMethod === 'random_draw';
  const drawProblem =
    wizardDrawPeriodProblem(accepted, show) ?? wizardDrawWindowProblem(accepted, show);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ListOrdered className="h-5 w-5 shrink-0" />
            How entries are accepted
          </div>
          <Button variant="ghost" size="touch" onClick={() => onEdit(WIZARD_STEP.LIMITS)}>
            <Edit className="h-4 w-4 mr-1" />
            Edit Limits
          </Button>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p>Entry method: {entryMethod === 'random_draw' ? 'Random draw' : 'First received'}</p>
        <p>
          Waitlist:{' '}
          {allowWaitlists
            ? waitlistLimit === null
              ? 'On, no size limit'
              : `On, up to ${waitlistLimit} dogs`
            : 'Off'}
        </p>
        {drawn && (
          <p>
            Draw period ends:{' '}
            {accepted.drawCloseDate
              ? formatEntryMoment(accepted.drawCloseDate, accepted.drawCloseTime ?? '23:59', 'long')
              : 'when entries close'}
          </p>
        )}
        {drawn && accepted.drawHeldOn && (
          <p>Draw held: {formatEntryDay(accepted.drawHeldOn, 'long')}</p>
        )}
        {drawProblem && (
          <p className="text-destructive" role="alert" data-testid="review-draw-window-problem">
            {drawProblem}
          </p>
        )}
      </CardContent>
    </Card>
  );
};
