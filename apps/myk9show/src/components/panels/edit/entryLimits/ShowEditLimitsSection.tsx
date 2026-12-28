import { ListChecks } from 'lucide-react';
import { FormField } from '@/components/common/FormField';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useShowTrials } from '@/hooks/queries/useShowTrials';
import type { FormValidation } from '@/hooks/useFormValidation';
import { mapDatabaseToTrial, type DbTrialWithShow } from '@/services/mappers/trialMappers';
import { PanelSection } from '../sections/PanelSections';
import type { ShowEditFormData } from '../ShowEditPanel.types';
import { ClassLimitsGroup } from './ClassLimitsGroup';
import { JudgeDayLimitsGroup } from './JudgeDayLimitsGroup';
import { LimitGroup } from './LimitGroup';
import { TrialLimitsGroup } from './TrialLimitsGroup';

/**
 * "Entry limits" in Edit show (MYK9-3700): every limit for the show in one place. Edit Trial and
 * Edit class keep their own boxes, which set the same numbers. Save Changes writes it all.
 */
export function ShowEditLimitsSection({
  data,
  form,
  reached,
}: {
  data: ShowEditFormData;
  form?: FormValidation<ShowEditFormData> | undefined;
  /** The per-judge, trial and class rows are read only once the section has been seen. */
  reached: boolean;
}) {
  const showId = reached && typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined;
  // Re-read on open: a limit just saved in Edit Trial must show here.
  const trialsRead = useShowTrials(showId ?? null, { refetchOnMount: 'always' });
  const trials = (trialsRead.data ?? []).map(row =>
    mapDatabaseToTrial(row as unknown as DbTrialWithShow)
  );
  const error = form?.getError('maxTotalEntries');

  return (
    <PanelSection section="limits" aria-label="Entry limits">
      <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ListChecks className="h-5 w-5" />
            Entry limits
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Every limit for this show. One dog in one class is one entry. When any one of them is
            full, new entries are not accepted there, or join the waitlist if you allow one.
          </p>
          <LimitGroup title="Whole show">
            <div className="max-w-56 pt-2">
              <FormField label="Show entry limit" fieldId="maxTotalEntries" error={error}>
                <Input
                  id="maxTotalEntries"
                  type="number"
                  value={data.maxTotalEntries || ''}
                  {...form?.getFieldProps('maxTotalEntries')}
                  onChange={e => {
                    const value = e.target.value;
                    const parsed = value === '' ? undefined : Number(value);
                    form?.setValue(
                      'maxTotalEntries',
                      parsed === undefined || Number.isNaN(parsed) ? undefined : parsed
                    );
                    form?.touchField('maxTotalEntries');
                  }}
                  onBlur={() => form?.touchField('maxTotalEntries')}
                  placeholder="Unlimited"
                  min="1"
                />
              </FormField>
            </div>
            <p className="pt-1 text-sm text-muted-foreground">For all classes and days.</p>
          </LimitGroup>
          {showId && <JudgeDayLimitsGroup showId={showId} />}
          {showId && !trialsRead.data && (
            <p
              role={trialsRead.isError ? 'alert' : undefined}
              className={
                trialsRead.isError ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'
              }
            >
              {trialsRead.isError
                ? 'Couldn’t load the trial and class limits. Close Edit show and open it again.'
                : 'Loading trial and class limits…'}
            </p>
          )}
          {showId && trials.length > 0 && (
            <>
              <TrialLimitsGroup showId={showId} trials={trials} />
              <ClassLimitsGroup showId={showId} trials={trials} />
            </>
          )}
        </CardContent>
      </Card>
    </PanelSection>
  );
}
